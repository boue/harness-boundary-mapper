import fs from "node:fs";

function exec(command: string): string {
  return command;
}

function fetch(url: string): string {
  return url;
}

exec("not-a-process-effect");
fetch("not-a-network-effect");
fs.promises.readFile("local.txt", "utf8");
