import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Ceilings on the whole repo. Raising one is the owner's call: delete something instead.
const LIMITS = {
  "source lines": 5500,
  "comment lines in source": 130,
  "test lines": 900,
  "snapshot lines": 60,
  "Markdown lines": 130,
};
const MARKDOWN = ["AGENTS.md", "CHANGELOG.md", "CLAUDE.md", "README.md"];

const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "--deduplicate"], { encoding: "utf8" })
  .split("\n")
  .filter(Boolean);
const lines = (keep) =>
  files.filter(keep).flatMap((file) => {
    try {
      return readFileSync(file, "utf8").trimEnd().split("\n");
    } catch {
      return [];
    }
  });

const isTest = (file) => /\.test\.ts$|^src\/test\//.test(file);
const source = lines((file) => /^src\/.*\.ts$/.test(file) && !isTest(file));
const found = {
  "source lines": source.length,
  "comment lines in source": source.filter((line) => /^\s*(\/[/*]|\*)/.test(line)).length,
  "test lines": lines(isTest).length,
  "snapshot lines": lines((file) => file.endsWith(".snap")).length,
  // The changelog is release-please's, and CLAUDE.md links to AGENTS.md.
  "Markdown lines": lines((file) => ["AGENTS.md", "README.md"].includes(file)).length,
};

const problems = [
  ...Object.entries(LIMITS)
    .filter(([name, limit]) => found[name] > limit)
    .map(([name, limit]) => `${found[name]} ${name}, over the limit of ${limit}`),
  ...files
    .filter((file) => /\.mdx?$/.test(file) && !MARKDOWN.includes(file))
    .map((file) => `${file}: new Markdown files are not allowed`),
];
console.table(found);
for (const problem of problems) console.error(problem);
process.exitCode = problems.length > 0 ? 1 : 0;
