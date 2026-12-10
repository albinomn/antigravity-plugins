import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const entry = resolve(root, "src", "ui", "app.ts");
const templatePath = resolve(root, "src", "ui", "index.html");
const outPath = resolve(root, "dist", "app.html");

const built = await Bun.build({
  entrypoints: [entry],
  target: "browser",
  format: "esm",
  minify: true,
});

if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}

const js = await built.outputs[0]!.text();
const html = readFileSync(templatePath, "utf8");
const safeJs = js.replace(/<\/script/gi, "<\\/script");
const finalHtml = html.replace(
  "<!-- INLINE_SCRIPT -->",
  () => `<script type="module">\n${safeJs}\n</script>`,
);

if (finalHtml.indexOf("<!doctype html>") !== finalHtml.lastIndexOf("<!doctype html>")) {
  throw new Error("Corrupted HTML output: duplicated doctype detected");
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, finalHtml, "utf8");
console.log(`Built ${outPath} (${Buffer.byteLength(finalHtml, "utf8")} bytes)`);
