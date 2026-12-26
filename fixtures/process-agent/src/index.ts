import { exec as run, spawn, execFile, fork } from "node:child_process";
import * as cp from "child_process";
import execa from "execa";
import axios, { create as makeClient } from "axios";

const payments = axios.create({ baseURL: "https://payments.example.com" });
const customers = makeClient({ baseURL: process.env.CRM_URL });

export function main(command: string): void {
  run("git status");
  run(command);
  spawn("npm", ["test"]);
  execFile("git", ["status"]);
  fork("./worker.js");
  cp.execSync("git status");
  execa("npm", ["test"]);
  payments.post("/refunds");
  customers.post("/sync");
}
