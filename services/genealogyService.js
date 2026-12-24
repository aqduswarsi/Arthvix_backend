const { MAX_LEVEL } = require("./levelPlan");

const Member = require("../models/member");
const User = require("../models/user");

const getAccountRole = (account, modelName) =>
  modelName === "Member" ? "member" : account.role || "user";

const getReferralId = (account) =>
  account.referral_id || account.referralCode || "";

const accountKey = (modelName, id) =>
  `${modelName}:${String(id)}`;

async function getAccountByIdentity(id, role) {
  if (role === "member") {
    const account = await Member.findById(id).lean();
    return account ? { account, modelName: "Member" } : null;
  }

  const account = await User.findById(id).lean();
  return account ? { account, modelName: "user" } : null;
}

async function getMemberRoot(id) {
  const account = await Member.findById(id).lean();
  return account ? { account, modelName: "Member" } : null;
}

function makeAccountView(account, modelName, generation) {
  return {
    _id: account._id,
    accountType: getAccountRole(account, modelName),
    memberId: account.memberId || null,
    name: account.name || "",
    email: account.email || "",
    referral_id: getReferralId(account),
    added_by: account.added_by || "",
    generation
  };
}

function getParentKey(child, byReferralId) {
  if (child.added_by && byReferralId.has(child.added_by)) {
    return byReferralId.get(child.added_by);
  }

  if (child.referredBy) {
    return accountKey(
      child.referredByModel || "user",
      child.referredBy
    );
  }

  return null;
}

async function getDescendants(root, maxGeneration = MAX_LEVEL) {
  const visited = new Set([
    accountKey(root.modelName, root.account._id)
  ]);

  const result = [];
  let frontier = [{ ...root, generation: 0 }];

  while (frontier.length && frontier[0].generation < Math.min(MAX_LEVEL, maxGeneration)) {
    const codes = [
      ...new Set(
        frontier.map((node) => getReferralId(node.account)).filter(Boolean)
      )
    ];

    const userIds = frontier
      .filter((node) => node.modelName === "user")
      .map((node) => node.account._id);

    const memberIds = frontier
      .filter((node) => node.modelName === "Member")
      .map((node) => node.account._id);

    const clauses = [];

    if (codes.length) {
      clauses.push({ added_by: { $in: codes } });
    }

    if (userIds.length) {
      clauses.push({
        referredBy: { $in: userIds },
        referredByModel: "user"
      });
    }

    if (memberIds.length) {
      clauses.push({
        referredBy: { $in: memberIds },
        referredByModel: "Member"
      });
    }

    if (!clauses.length) break;

    const [users, members] = await Promise.all([
      User.find({ $or: clauses }).lean(),
      Member.find({ $or: clauses }).lean()
    ]);

    const candidates = [
      ...users.map((account) => ({ account, modelName: "user" })),
      ...members.map((account) => ({ account, modelName: "Member" }))
    ];

    const byReferralId = new Map();

    for (const node of frontier) {
      const code = getReferralId(node.account);
      if (code) {
        byReferralId.set(
          code,
          accountKey(node.modelName, node.account._id)
        );
      }
    }

    const next = [];

    for (const candidate of candidates) {
      const identity = accountKey(
        candidate.modelName,
        candidate.account._id
      );

      if (visited.has(identity)) continue;

      const parentKey = getParentKey(
        candidate.account,
        byReferralId
      );

      const parent = frontier.find(
        (node) =>
          accountKey(node.modelName, node.account._id) === parentKey
      );

      if (!parent) continue;

      const generation = parent.generation + 1;
      if (generation > maxGeneration) continue;

      visited.add(identity);

      const item = { ...candidate, generation };
      result.push(item);
      next.push(item);
    }

    frontier = next;
  }

  return {
    rootReferralId: getReferralId(root.account),
    descendants: result
  };
}

function summarizeGenerations(descendants) {
  const generations = new Map();

  for (const node of descendants) {
    const current = generations.get(node.generation) || {
      generation: node.generation,
      totalCount: 0,
      memberCount: 0,
      userCount: 0
    };

    current.totalCount += 1;

    if (node.modelName === "Member") {
      current.memberCount += 1;
    } else {
      current.userCount += 1;
    }

    generations.set(node.generation, current);
  }

  return [...generations.values()].sort(
    (a, b) => a.generation - b.generation
  );
}

function buildTree(root, descendants) {
  const rootView = {
    ...makeAccountView(root.account, root.modelName, 0),
    children: []
  };

  const nodeByIdentity = new Map([
    [accountKey(root.modelName, root.account._id), rootView]
  ]);

  const referralIdentity = new Map();
  const all = [{ ...root, generation: 0 }, ...descendants];

  for (const node of all) {
    const referralId = getReferralId(node.account);

    if (referralId) {
      referralIdentity.set(
        referralId,
        accountKey(node.modelName, node.account._id)
      );
    }

    const identity = accountKey(
      node.modelName,
      node.account._id
    );

    if (!nodeByIdentity.has(identity)) {
      nodeByIdentity.set(identity, {
        ...makeAccountView(
          node.account,
          node.modelName,
          node.generation
        ),
        children: []
      });
    }
  }

  for (const node of descendants) {
    const parentIdentity = getParentKey(
      node.account,
      referralIdentity
    );

    const parent = nodeByIdentity.get(parentIdentity);

    const current = nodeByIdentity.get(
      accountKey(node.modelName, node.account._id)
    );

    if (
      parent &&
      current &&
      !parent.children.some(
        (child) =>
          String(child._id) === String(current._id) &&
          child.accountType === current.accountType
      )
    ) {
      parent.children.push(current);
    }
  }

  return rootView;
}

// ========================================
// GLOBAL ADMIN GENEALOGY
// ========================================

async function getAllAccounts() {
  const [users, members] = await Promise.all([
    User.find().select("-password").lean(),
    Member.find().select("-password -bankDetails").lean()
  ]);

  return [
    ...users.map((account) => ({
      account,
      modelName: "user"
    })),
    ...members.map((account) => ({
      account,
      modelName: "Member"
    }))
  ];
}

function buildGlobalForest(accounts) {
  const nodeMap = new Map();
  const referralMap = new Map();

  for (const item of accounts) {
    const identity = accountKey(
      item.modelName,
      item.account._id
    );

    nodeMap.set(identity, {
      ...item,
      generation: null,
      children: []
    });

    const code = getReferralId(item.account);

    // Referral IDs should be unique across account types.
    // Keep the first match if old data contains a duplicate.
    if (code && !referralMap.has(code)) {
      referralMap.set(code, identity);
    }
  }

  const roots = [];

  for (const [identity, node] of nodeMap) {
    let parentIdentity = null;

    // Prefer the direct MongoDB relationship.
    if (node.account.referredBy) {
      const modelName = node.account.referredByModel || "user";
      const possibleParent = accountKey(
        modelName,
        node.account.referredBy
      );

      if (nodeMap.has(possibleParent) && possibleParent !== identity) {
        parentIdentity = possibleParent;
      }
    }

    // Fallback to added_by referral code.
    if (!parentIdentity && node.account.added_by) {
      const possibleParent = referralMap.get(node.account.added_by);

      if (possibleParent && possibleParent !== identity) {
        parentIdentity = possibleParent;
      }
    }

    if (parentIdentity) {
      node.parentIdentity = parentIdentity;
      nodeMap.get(parentIdentity).children.push(node);
    } else {
      roots.push(node);
    }
  }

  // Assign generation numbers and protect against disconnected cycles.
  const visited = new Set();

  function assignGenerations(root) {
    const queue = [{ node: root, generation: 0 }];

    while (queue.length) {
      const current = queue.shift();
      const identity = accountKey(
        current.node.modelName,
        current.node.account._id
      );

      if (visited.has(identity)) continue;

      visited.add(identity);
      current.node.generation = current.generation;

      for (const child of current.node.children) {
        queue.push({
          node: child,
          generation: current.generation + 1
        });
      }
    }
  }

  roots.forEach(assignGenerations);

  // If old/corrupt data contains a cycle, show the remaining
  // accounts as separate roots instead of hiding them.
  for (const [identity, node] of nodeMap) {
  if (!visited.has(identity)) {
    if (node.parentIdentity) {
      const oldParent = nodeMap.get(node.parentIdentity);

      if (oldParent) {
        oldParent.children = oldParent.children.filter(
          (child) =>
            accountKey(child.modelName, child.account._id) !== identity
        );
      }
    }

    node.parentIdentity = null;
    roots.push(node);
    assignGenerations(node);
  }
}

  function toTree(node) {
    return {
      ...makeAccountView(
        node.account,
        node.modelName,
        node.generation
      ),
      children: node.generation < MAX_LEVEL ? node.children.map(toTree) : []
    };
  }

  const flatAccounts = [...nodeMap.values()];

  const generationCounts = summarizeGenerations(
    flatAccounts
      .filter((node) => node.generation > 0 && node.generation <= MAX_LEVEL)
  );

  return {
    tree: roots.map(toTree),
    roots: roots.map((node) =>
      makeAccountView(node.account, node.modelName, 0)
    ),
    flatAccounts,
    generationCounts,
    totalAccounts: flatAccounts.length,
    totalUsers: flatAccounts.filter(
      (node) => node.modelName === "user"
    ).length,
    totalMembers: flatAccounts.filter(
      (node) => node.modelName === "Member"
    ).length
  };
}

module.exports = {
  getAccountByIdentity,
  getMemberRoot,
  getDescendants,
  summarizeGenerations,
  buildTree,
  makeAccountView,
  getAllAccounts,
  buildGlobalForest
};
