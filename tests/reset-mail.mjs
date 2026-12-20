// Run from the repository root after dotnet build backend/DocuMind.csproj.
// DOCUMIND_TEST_DB must point to a disposable PostgreSQL database.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

assert(process.env.DOCUMIND_TEST_DB, "Set DOCUMIND_TEST_DB to a disposable database.");
const messages = [];
const smtp = createServer(socket => {
  socket.on("error", err => {
    if (err.code !== "ECONNRESET") throw err;
  });
  socket.write("220 localhost\r\n");
  let buffer = "", data = null;
  socket.on("data", chunk => {
    buffer += chunk;
    while (buffer.includes("\r\n")) {
      const line = buffer.slice(0, buffer.indexOf("\r\n"));
      buffer = buffer.slice(line.length + 2);
      if (data !== null) {
        if (line !== ".") { data += line + "\n"; continue; }
        messages.push(data);
        data = null;
      } else if (line === "DATA") {
        data = "";
        socket.write("354 send message\r\n");
        continue;
      } else if (line === "QUIT") return socket.end("221 bye\r\n");
      socket.write("250 OK\r\n");
    }
  });
});
await new Promise(resolve => smtp.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:51872";
const api = spawn("dotnet", ["bin/Debug/net8.0/DocuMind.dll"], {
  cwd: "backend", stdio: "inherit", windowsHide: true,
  env: {
    ...process.env, ASPNETCORE_ENVIRONMENT: "Development", ASPNETCORE_URLS: url,
    ConnectionStrings__Default: process.env.DOCUMIND_TEST_DB, Database__ApplyMigrations: "true",
    MlService__BaseUrl: "http://127.0.0.1:1", Logging__LogLevel__Default: "Warning",
    DataProtection__KeyPath: "../.tmp/reset-test-keys", Storage__BasePath: "../.tmp/reset-test-storage",
    Smtp__Host: "127.0.0.1", Smtp__Port: String(smtp.address().port),
    Smtp__Username: "", Smtp__Password: "", Smtp__From: "reset@example.test"
  }
});
async function post(route, body, status, cookie = "") {
  const res = await fetch(url + "/api/auth/" + route, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-DocuMind-Request": "1", cookie }
  });
  assert.equal(res.status, status, route + " returned " + res.status);
  return res;
}
try {
  for (let i = 0; i < 80; i++) {
    assert.equal(api.exitCode, null, "Backend exited");
    if (await fetch(url + "/health").then(res => res.ok).catch(() => false)) break;
    await delay(250);
  }
  const email = randomUUID() + "@example.test";
  const password = "Test!" + randomUUID();
  const registration = await post("register", { email, password }, 200);
  const cookie = registration.headers.get("set-cookie").split(";")[0];
  const saved = await (await post("recovery-code", { password }, 200, cookie)).json();
  await post("request-reset-code", { email: "missing@example.test" }, 202);
  await post("request-reset-code", { email }, 202);
  for (let i = 0; !messages.length && i < 50; i++) await delay(100);
  assert.equal(messages.length, 1);
  assert(messages[0].includes(email));
  const body = messages[0].split("\n\n").slice(1).join("\n\n");
  const decoded = /transfer-encoding: base64/i.test(messages[0]) ? Buffer.from(body, "base64").toString() : body;
  const code = decoded.match(/\b[A-F0-9]{16}\b/)?.[0];
  assert(code, "Missing email code");
  const newPassword = "Changed!" + randomUUID();
  await post("reset-password", { email, code: "wrong", newPassword }, 400);
  await post("reset-password", { email, code, newPassword }, 200);
  await post("reset-password", { email, code, newPassword: password }, 400);
  await post("reset-password", { email, code: saved.code, newPassword: password }, 400);
  await post("login", { email, password: newPassword }, 200);
  console.log("Email reset passed");
} finally {
  api.kill();
  smtp.close();
}
