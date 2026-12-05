const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "backend");
let removed = 0;

function clean(dir, test) {
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir)) {
    if (test(f)) {
      fs.rmSync(path.join(dir, f), { force: true, recursive: true });
      removed++;
      console.log("removed " + path.join(dir, f));
    }
  }
}

clean(path.join(root, "data"), (f) => /\.sqlite/.test(f));
clean(path.join(root, "storage", "replica1"), (f) => f.endsWith(".json"));
clean(path.join(root, "storage", "replica2"), (f) => f.endsWith(".json"));
console.log(`Demo data reset complete (${removed} file(s) removed).`);
