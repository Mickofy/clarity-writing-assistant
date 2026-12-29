const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {createUsage} = require("../src/usage");
const {hasSecureStorage} = require("../src/main/secure-storage");

test("credentials and writing history reject basic text storage on Linux", () => {
  const storage = {isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "basic_text"};
  assert.equal(hasSecureStorage(storage, "linux"), false);
  assert.equal(hasSecureStorage(storage, "win32"), true);
});

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-usage-"));
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}));
  const crypto = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptString: data => Buffer.from(data),
    decryptString: bytes => bytes.toString(),
  };
  return {dir, open: () => createUsage(dir, crypto, () => {}), crypto};
}

test("counts requests and accepted fixes without saving drafts by default", t => {
  const {open} = fixture(t);
  const activity = open();
  activity.start(true)(.003);
  activity.start(false)(undefined);
  activity.accept("We was", "We were");
  assert.deepEqual(open().review(), []);
  assert.deepEqual(Object.values(open().snapshot().days), [
    {requests:2,live:1,accepted:1,priced:1,usd:.003},
  ]);
});

test("review is bounded, persists across restart, clears, and fails closed without encryption", t => {
  const {open, crypto} = fixture(t);
  const activity = open();
  for (let i=0; i<51; i++) activity.accept("before"+i, "after", true);
  const entries = open().review();
  assert.equal(entries.length, 50);
  assert.equal(entries[0].before, "before50");
  assert.equal(entries.at(-1).before, "before1");
  activity.review(true);
  assert.deepEqual(open().review(), []);
  crypto.isEncryptionAvailable = () => false;
  activity.accept("private", "Private.", true);
  assert.ok(activity.snapshot().warning);
  assert.deepEqual(open().review(), []);
});

test("local checks persist separately without increasing AI requests or cost", t => {
  const {open} = fixture(t);
  open().local();
  assert.deepEqual(Object.values(open().snapshot().days), [
    {requests:0,live:0,accepted:0,priced:0,usd:0,local:1},
  ]);
});

test("AI request text is opt-in, encrypted separately and cleared without affecting totals", t => {
  const {open,dir,crypto} = fixture(t);
  const usage = open();
  const request = {source:"floating", reasons:["spelling"], text:"private sentence"};
  usage.start(true,request)(undefined,"failed");
  usage.start(true,{...request,saveText:true})(.002,"unchanged");
  const disk = fs.readFileSync(path.join(dir,"activity.json"),"utf8");
  assert.ok(!disk.includes(request.text));
  const [saved,hidden] = open().requestLog();
  assert.equal(saved.text, request.text);
  assert.equal(saved.outcome,"unchanged");
  assert.deepEqual(saved.reasons, ["spelling"]);
  assert.equal(hidden.text,undefined);
  assert.equal(hidden.outcome,"failed");
  crypto.isEncryptionAvailable = () => false;
  usage.start(true,{...request,saveText:true})(undefined,"changed");
  assert.equal(open().requestLog()[0].locked,true);
  assert.equal(open().requestLog()[0].text,undefined);
  const finish = usage.start(true,request);
  usage.requestLog(true);
  finish(.01,"changed");
  assert.deepEqual(open().requestLog(),[]);
  assert.equal(Object.values(open().snapshot().days)[0].requests,4);
});

test("request log keeps the last 50 attempts and handles existing activity files", t => {
  const {open,dir} = fixture(t);
  fs.writeFileSync(path.join(dir,"activity.json"),JSON.stringify({days:{},entries:[]}));
  const usage = open();
  assert.equal(usage.snapshot().warning,"");
  for(let i=0;i<51;i++) usage.start(false,{source:"grammar",reasons:["direct"],saveText:true,text:"Sentence "+i})();
  assert.equal(open().requestLog().length,50);
  assert.equal(open().requestLog().at(-1).text,"Sentence 1");
});

test("only accepted AI grammar edits teach reusable rules, independently of history",t=>{
  const {open,dir}=fixture(t);
  const usage=open();
  usage.accept("She go to school yesterday.","She went to school yesterday.",false,false);
  usage.accept("She go to school yesterday.","She went to the office yesterday.",false,true);
  assert.deepEqual(usage.snapshot().patterns,[]);
  usage.accept("She go to school yesterday.","She went to school yesterday.",false,true);
  const restored=open();
  assert.equal(restored.suggest("They send the invoice last week.").text,"They sent the invoice last week.");
  assert.equal(restored.suggest("They send the invoice every week."),undefined);
  assert.equal(restored.suggest("They send an invoice and call yesterday."),undefined);
  assert.ok(!fs.readFileSync(path.join(dir,"activity.json"),"utf8").includes("school"));
  restored.forgetPatterns();
  assert.deepEqual(open().snapshot().patterns,[]);
});
