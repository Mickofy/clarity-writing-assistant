const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { createInterface } = require("node:readline");
const manifest = require("../src/local-grammar.json");

const root = path.join(__dirname, "..");
const ltRoot = path.join(root, ".artifacts", "local-grammar");
const javaExe = path.join(ltRoot, ...manifest.jdk.java.split("/"));
const javacExe = path.join(ltRoot, ...manifest.jdk.javac.split("/"));
const ltDir = path.join(ltRoot, manifest.languageTool.dir);
const ltJar = path.join(ltRoot, ...manifest.languageTool.jar.split("/"));
const bridgeSrc = path.join(root, "src", "ClarityGrammar.java");

const installed = [javaExe, javacExe, ltJar, bridgeSrc].every((p) => fs.existsSync(p));

test(
  "ClarityGrammar.java compiles and handles core grammar rules and invalid JSON",
  { skip: !installed, timeout: 60000 },
  async (t) => {
    const classesDir = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-java-test-"));
    const cp = [ltDir, path.join(ltDir, "libs", "*")].join(path.delimiter);
    const compile = spawnSync(
      javacExe,
      ["-encoding", "UTF-8", "-cp", cp, "-d", classesDir, bridgeSrc],
      { encoding: "utf8" },
    );
    assert.equal(compile.status, 0, compile.stderr || compile.stdout);

    const runCp = [classesDir, ltDir, path.join(ltDir, "libs", "*")].join(path.delimiter);
    const child = spawn(
      javaExe,
      ["-Xmx384m", "-XX:TieredStopAtLevel=1", "-Djava.awt.headless=true", "-cp", runCp, "ClarityGrammar"],
      { cwd: ltDir, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    t.after(() => {
      try { child.kill(); } catch {}
      fs.rmSync(classesDir, { recursive: true, force: true });
    });

    const ready = await lines.next();
    assert.equal(ready.value, "READY");

    const check = async (input) => {
      child.stdin.write(input + "\n");
      const { value } = await lines.next();
      return JSON.parse(value);
    };

    const demo = await check(JSON.stringify("Can you clean up these mess?"));
    assert.ok(demo.some((m) => m.rule === "DEMONSTRATIVE_AGREEMENT" && m.options[0] === "this"));

    const time = await check(JSON.stringify("I was born on 1995."));
    assert.ok(time.some((m) => m.rule === "PREPOSITION_TIME" && m.options[0] === "in"));

    const place = await check(JSON.stringify("I went to home."));
    assert.ok(place.some((m) => m.options?.includes("went home") || m.options?.includes("home")));

    const colloc = await check(JSON.stringify("Please reply my email."));
    assert.ok(colloc.some((m) => m.rule === "PREPOSITION_COLLOCATION"));

    const gerund = await check(JSON.stringify("Before to leave, call me."));
    assert.ok(gerund.some((m) => m.rule === "PREPOSITION_GERUND"));

    const irreg = await check(JSON.stringify("I have saw that movie."));
    assert.ok(irreg.some((m) => m.rule === "IRREGULAR_PARTICIPLE" && m.options[0] === "seen"));

    const homophone = await check(JSON.stringify("We met in there office."));
    assert.ok(homophone.some((m) => m.rule === "HOMOPHONE_CONTEXT" && m.options[0] === "their"));

    const mismatch = await check(JSON.stringify("She goes to school yesterday."));
    assert.ok(mismatch.some((m) => m.rule === "PAST_TENSE_MISMATCH"));

    const titleTypo = await check(JSON.stringify("Todey is a good day."));
    assert.ok(
      titleTypo.some(
        (m) => m.rule === "MORFOLOGIK_RULE_EN_US" && m.options[0] === "Today" && m.commonWord === true,
      ),
    );

    const passiveRec = await check(JSON.stringify("When are they recommended to use and give me an example."));
    assert.ok(
      passiveRec.some((m) => m.rule === "ADMIT_ENJOY_VB" && Array.isArray(m.options) && m.options.length === 0),
      JSON.stringify(passiveRec),
    );
    assert.ok(!passiveRec.some((m) => m.options?.includes("recommended using")));

    const passiveInf = await check(JSON.stringify("When are they recommended to be used?"));
    assert.ok(
      !passiveInf.some((m) => m.rule === "ADMIT_ENJOY_VB"),
      JSON.stringify(passiveInf),
    );

    const beenSave = await check(JSON.stringify("The file has been save."));
    assert.ok(
      beenSave.some((m) => m.rule === "SAVE_SAFE" && Array.isArray(m.options) && m.options.length === 0),
      JSON.stringify(beenSave),
    );
    assert.ok(!beenSave.some((m) => m.options?.includes("safe")));

    const malformed = await check("{not-json");
    assert.equal(malformed, null);
  },
);
