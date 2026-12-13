"use strict";
// Build a single offline file from the browser UI and the shared CLI implementation.
const fs = require("node:fs");
const path = require("node:path");
const read = name => fs.readFileSync(path.join(__dirname, name), "utf8").replace(/\r\n/g, "\n");
const tag = '<script src="flow.js"></script>';
const source = read("index.html");
const engine = read("flow.js");
if (source.split(tag).length !== 2 || /<\/script/i.test(engine)) {
  throw new Error("Cannot safely inline flow.js");
}
const html = source.replace(tag, () => "<script>" + engine + "</script>");
if (require.main === module) {
  fs.writeFileSync(path.join(__dirname, "structure-flow.html"), html);
}
module.exports = html;
