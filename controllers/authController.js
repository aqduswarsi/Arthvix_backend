const jwt = require('jsonwebtoken');
const User = require('../models/user');
const Member = require('../models/member');
const { ensureAdminReferral, generateUniqueCode, generateMemberId } = require('../utils/referral');

const resolveRegistrationReferrer = async (requestedCode, defaultAdmin) => {
  const admin = defaultAdmin || await User.findOne({ role: 'admin' });
  if (!admin) throw new Error('Admin referral account is not configured.');

  const adminCode = await ensureAdminReferral(admin);
  const code = String(requestedCode || '').trim().toUpperCase();
  if (!code || code === adminCode) {
    return { referrer: admin, referredByModel: 'user', referralCode: adminCode, isDefault: true };
  }

  const userReferrer = await User.findOne({ $or: [{ referral_id: code }, { referralCode: code }] });
  if (userReferrer) {
    const referralId = userReferrer.referral_id || userReferrer.referralCode;
    return { referrer: userReferrer, referredByModel: 'user', referralCode: referralId, isDefault: false };
  }

  const memberReferrer = await Member.findOne({ $or: [{ referral_id: code }, { referralCode: code }] });
  if (memberReferrer) {
    const referralId = memberReferrer.referral_id || memberReferrer.referralCode;
    return { referrer: memberReferrer, referredByModel: 'Member', referralCode: referralId, isDefault: false };
  }

  throw new Error('Referral code is invalid.');
};

exports.getRegistrationReferral = async (req, res) => {
  try {
    const resolved = await resolveRegistrationReferrer(req.query.referralCode);
    return res.status(200).json({
      success: true,
      referralCode: resolved.referralCode,
      referralName: resolved.referrer.name,
      referralType: resolved.referredByModel === 'Member' ? 'member' : resolved.referrer.role,
      isDefaultAdminReferral: resolved.isDefault
    });
  } catch (err) {
    return res.status(400).json({ success: false, message: err.message });
  }
};

const signToken = (id, role, sessionVersion) =>
  jwt.sign(
    { id, role, sessionVersion },
    process.env.JWT_SECRET,
    {
      expiresIn: String(process.env.JWT_EXPIRES_IN || '7d').trim(),
    }
  );

exports.register = (req, res) => exports.createAccount(req, res);

exports.createAccount = async (req, res, admin) => {
  try {
    const { name, email, phone, state, password, referralCode } = req.body;
    if (!name || !email || !phone || !state || !password) {
      return res.status(400).json({ message: 'Name, email, phone, state, and password are required.' });
    }
    if (typeof phone !== 'string' || !/^[0-9]{10}$/.test(phone)) {
      return res.status(400).json({ message: 'Phone must be a 10-digit number.' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedName = String(name).trim();
    const normalizedState = String(state).trim();
    const [existingEmail, existingUserPhone, existingMemberPhone, memberEmail] = await Promise.all([
      User.findOne({ email: normalizedEmail }),
      User.findOne({ phone }),
      Member.exists({ phone }),
      Member.exists({ email: normalizedEmail })
    ]);
    if (existingEmail || memberEmail) return res.status(409).json({ message: 'An account with this email already exists.' });
    if (existingUserPhone || existingMemberPhone) {
      return res.status(409).json({ message: 'An account with this phone number already exists.' });
    }

    const resolved = await resolveRegistrationReferrer(referralCode, admin);
    const ownReferralCode = await generateUniqueCode('REF');
    const user = await Member.create({
      memberId: await generateMemberId(),
      name: normalizedName,
      email: normalizedEmail,
      phone,
      state: normalizedState,
      password,
      referralCode: ownReferralCode,
      referral_id: ownReferralCode,
      added_by: resolved.referralCode,
      referredBy: resolved.referrer._id,
      referredByModel: resolved.referredByModel
    });
    const profile = {
      id: user._id, memberId: user.memberId, role: 'member',
      name: user.name, email: user.email, phone, state: user.state,
      referralCode: user.referralCode, referral_id: user.referral_id,
      added_by: user.added_by, sponsor: resolved.referrer.name,
      referredByCode: resolved.referralCode, referredByName: resolved.referrer.name
    };
    if (admin) return res.status(201).json({ member: profile });
    // The mobile registration client expects the "user" response key.
    return res.status(201).json({ token: signToken(user._id, 'member'), user: profile });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'Account already exists. Please check email and phone.' });
    res.status(err.message === 'Admin referral account is not configured.' ? 503 : 400).json({ message: err.message });
  }
};

const handleLogin = async (req, res, requiredRole) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== "string" || typeof password !== "string" || !email.trim() || !password) {
      return res.status(400).json({ message: 'Enter your email and password.' });
    }

    const dedicated = process.env.ADMIN_STORAGE === 'admins';
    const user = await User.findOne({ email: email.trim().toLowerCase(), role: requiredRole })
      .select(dedicated ? '+password +sessionVersion' : '+password');
    if (
      !user || (dedicated && !user.sessionVersion) ||
      !(await user.comparePassword(password)) ||
      user.role !== requiredRole
    ) {
      return res.status(401).json({
        message: requiredRole === 'admin'
          ? 'The admin email or password is incorrect.'
          : 'The email or password is incorrect.',
      });
    }

    const token = signToken(user._id, user.role, user.sessionVersion);
    res.json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.memberLogin = async (req, res) => {
  const { phone, email, password } = req.body;
  const byEmail = typeof email === 'string' && email.trim();
  if (typeof password !== 'string' || (!byEmail && (typeof phone !== 'string' || !/^[0-9]{10}$/.test(phone)))) {
    return res.status(400).json({ message: 'Enter a phone number or email and password.' });
  }
  const filter = byEmail ? { email: email.trim().toLowerCase() } : { phone };
  const member = await Member.findOne(filter).select('+password');
  if (!member && byEmail && process.env.ADMIN_STORAGE !== 'admins') return handleLogin(req, res, 'user');
  if (!member || !(await member.comparePassword(password))) {
    return res.status(401).json({ message: 'Incorrect login details.' });
  }
  if (member.status !== 'active') return res.status(403).json({ message: 'Account inactive.' });
  const { _id, memberId, name, state, referralCode, referral_id, status, createdAt } = member;
  const profile = { _id, id: _id, memberId, name, state, referralCode, referral_id, status,
    email: member.email, phone: member.phone, role: 'member', joinedAt: createdAt };
  return res.json({ token: signToken(_id, 'member'), member: profile, user: profile });
};
exports.login = exports.memberLogin;
exports.adminLogin = (req, res) => handleLogin(req, res, 'admin');

exports.me = async (req, res) => {
  const { bankDetails, sessionVersion, password, ...profile } = req.user.toObject?.() ?? req.user;
  res.json({ user: { ...profile, joinedAt: profile.createdAt } });
};
