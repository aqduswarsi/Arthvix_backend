const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const mongoose = require("mongoose");
const express = require("express");
async function start(t) {
  const dir = await mkdtemp(join(tmpdir(), "arthvix-test-"));
  const port = 30000 + Math.floor(Math.random() * 15000);
  const host = "127.0.0.1:" + port;
  const db = spawn(process.env.MONGOD_BIN, ["--bind_ip", "127.0.0.1", "--port", String(port),
    "--dbpath", dir, "--replSet", "localTest", "--logpath", join(dir, "mongo.log")]);
  t.after(async () => {
    await mongoose.disconnect();
    if (db.exitCode == null && db.pid) {
      const done = once(db, "exit");
      db.kill();
      await done;
    }
    await rm(dir, { recursive: true, force: true });
  });
  await once(db, "spawn");
  const uri = "mongodb://" + host + "/membership_test";
  const client = new mongoose.mongo.MongoClient(uri + "?directConnection=true", { serverSelectionTimeoutMS: 8000 });
  try {
    await client.db("admin").command({ replSetInitiate: { _id: "localTest", members: [{ _id: 0, host }] } });
  } finally { await client.close(); }
  await mongoose.connect(uri + "?replicaSet=localTest", { serverSelectionTimeoutMS: 10000 });
  process.env.JWT_SECRET = "only-for-local-membership-tests";
  const app = express();
  app.use(express.json());
  for (const name of ["auth", "member", "genealogy"]) {
    app.use(name === "member" ? "/members" : "/" + name, require("../routes/" + name + "Routes"));
  }
  app.use("/admin", require("../routes/admin"));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  return async (path, body, token, status = body ? 201 : 200, method = body ? "POST" : "GET") => {
    const response = await fetch("http://127.0.0.1:" + server.address().port + path, {
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (token || "") },
      method, body: JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status, status, path + " " + (result.message || ""));
    return result;
  };
}

module.exports = start;
