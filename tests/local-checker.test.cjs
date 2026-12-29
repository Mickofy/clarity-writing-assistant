const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createLocalChecker, localFirst} = require("../src/local-checker");
const {createLiveGrammar} = require("../src/live-grammar");

test("AI-only uses the provider directly and respects stale checks", async () => {
  const calls = [];
  const check = localFirst({
    aiOnly: () => true,
    localOnly: () => false,
    analyze: () => assert.fail("local analysis should not run"),
    secondPass: () => assert.fail("local grammar should not run"),
    countLocal: () => assert.fail("AI requests are not local checks"),
    remote: async (text, reasons) => { calls.push({ text, reasons }); return { ok:true, result:{text:"Fixed."} }; },
  });
  assert.equal((await check("Draft")).result.text, "Fixed.");
  assert.deepEqual(calls, [{ text:"Draft", reasons:["aiOnly"] }]);
  assert.equal(await check("Stale", () => false), undefined);
  assert.equal(calls.length, 1);
});

test("bundled Harper checks common chat errors without AI and refers uncertain drafts", async t => {
  const dictionary = createLocalChecker();
  t.after(dictionary.stop);
  const calls = [];
  let local = 0;
  const check = localFirst({
    analyze:dictionary.analyze, localOnly:()=>false, countLocal:()=>local++,
    remote:async text => { calls.push(text); return {ok:true, result:{text}}; },
  });
  const examples = [
    ["We was here.", "We were here."],
    ["i will checks it.", "I will check it."],
    ["I recieved teh email.", "I received the email."],
    ["😃 I dont know.", "😃 I don't know."],
    ["I has a apple.", "I have an apple."],
    ["Thanks, Micko!", "Thanks, Micko!"],
    ["I dont know @teh", "I don't know @teh"],
    ["Please see https://example.com/teh","Please see https://example.com/teh"],
    ["I am interested on this job.", "I am interested in this job."],
    ["Let us discuss about the project.", "Let us discuss the project."],
    ["I could of done it.", "I could have done it."],
    ["I am agree with you.", "I agree with you."],
    ["I have two childs.", "I have two children."],
    ["I need some informations.", "I need some information."],
    ["thats wierd", "That's weird"],
    ["I will sned teh email tommorow.", "I will send the email tomorrow."],
    ["Thsi is realy good.", "This is really good."],
    ["Send HELO to the server.", "Send HELO to the server."],
    ["Micko is here.", "Micko is here."],
    ["He is one of the team.", "He is one of the team."],
    ["I suggest he go now.", "I suggest he go now."],
    ["I demand she stop.", "I demand she stop."],
  ];
  for (const [input, expected] of examples) {
    const result = await check(input);
    assert.equal(result.local, true, input);
    assert.equal(result.result.text, expected);
  }
  assert.equal(local, examples.length);
  assert.deepEqual(calls, []);
  for (const text of ["how are you doins", "She go to school yesterday.", "I am go to the store."]) await check(text);
  assert.deepEqual(calls, ["how are you doins", "She go to school yesterday.", "I am go to the store."]);
});

test("local-only never sends uncertain text or falls through on engine failure", async () => {
  let offline = true;
  let result = {text:"Draft", needsAI:true};
  const check = localFirst({
    analyze:async () => { offline = !offline; return result; },
    localOnly:()=>offline, countLocal:()=>{}, remote:()=>assert.fail("unexpected network"),
  });
  assert.equal((await check("draft")).local, true);
  assert.equal((await check("draft")).local, true);
  result = null;
  assert.equal((await check("draft")).ok, false);
});

test("reset on pause or field change and newer edits block delayed AI fallback", async t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  let finish;
  let calls = 0;
  const check = localFirst({
    analyze:()=>new Promise(resolve=>{finish=resolve;}),
    localOnly:()=>false, countLocal:()=>{}, remote:()=>calls++,
  });
  const grammar = createLiveGrammar(check, ()=>{});
  for (const invalidate of [grammar.reset, ()=>grammar.edit("New text")]) {
    grammar.edit("Old text.");
    t.mock.timers.tick(450);
    invalidate();
    finish({text:"Old text.",needsAI:true});
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.equal(calls,0);
});

test("a cosmetic edit cannot hide an unresolved grammar choice", async () => {
  const calls = [];
  const check = localFirst({
    analyze:async () => ({text:"A draft", needsAI:false}),
    secondPass:async () => [{start:2,end:7,category:"GRAMMAR",options:["test","note"]}],
    localOnly:()=>false, remote:async (text,reasons)=>{calls.push([text,reasons]);return {ok:true};},
    countLocal:()=>assert.fail(),
  });
  await check("a draft");
  assert.deepEqual(calls,[["a draft",["ltChoices"]]]);
});

test("conflicting grammar rules stop and flag partial edits in local-only mode", async () => {
  let passes = 0;
  const check = localFirst({
    analyze:async text => ({text, needsAI:false}),
    secondPass:async text => {
      passes++;
      return [{start:0,end:1,category:"GRAMMAR",options:[text==="A"?"B":"A"]}];
    },
    localOnly:()=>true, remote:()=>assert.fail(), countLocal:()=>{},
  });
  assert.equal((await check("A")).partial,true);
  assert.equal(passes,2);
});

test("learned grammar generalizes across subjects and verbs without copying content",()=>{
  const {infer,apply}=require("../src/learning");
  for (const [input,output,next,expected] of [
    ["I will checks it.","I will check it.","They did went home.","They did go home."],
    ["She go home.","She goes home.","They writes emails.","They write emails."],
    ["I am go home.","I am going home.","They are work today.","They are working today."],
    ["I am go home.","I am going home.","We are debug the app.","We are debugging the app."],
    ["She deploy the fix yesterday.","She deployed the fix yesterday.","We plan the sprint last week.","We planned the sprint last week."],
    ["He study English yesterday.","He studied English yesterday.","They know the answer yesterday.","They knew the answer yesterday."],
  ]) {
    const learned = {[infer(input,output)]:1};
    assert.equal(apply(next,learned)?.text,expected);
    assert.equal(apply(expected,learned),undefined);
  }
});

test("learned patterns leave ambiguous complements and unchanged past forms alone",()=>{
  const {apply}=require("../src/learning");
  for (const text of ["It is open today.", "It is clean.", "It is set for Monday.",
    "She is close to home.", "He read the book.", "She put it here.",
    "It is fix now.", "It is use in prod.", "It is send now.", "It is deploy now."]) {
    assert.equal(apply(text,{progressive:1,agreement:1}),undefined,text);
  }
});

test("personal dictionary words skip Harper spelling and contextOnly clears only without tenseMismatch", async t => {
  const dictionary = createLocalChecker();
  t.after(dictionary.stop);
  const custom = await dictionary.analyze("I saw a florb.", ["florb"]);
  assert.equal(custom.needsAI, false);
  assert.equal(custom.text, "I saw a florb.");

  const calls = [];
  const check = localFirst({
    analyze: async text => ({ text, needsAI: true, contextOnly: true, reasons: ["context"] }),
    secondPass: async text => text.includes("goes")
      ? [{ start: 4, end: 8, rule: "PAST_TENSE_MISMATCH", category: "GRAMMAR", options: [] }]
      : [],
    localOnly: () => false,
    countLocal: () => {},
    remote: async (text, reasons) => { calls.push({ text, reasons }); return { ok: true, result: { text } }; },
  });
  const ok = await check("I finished it yesterday.");
  assert.equal(ok.local, true);
  assert.equal(calls.length, 0);
  await check("She goes home yesterday.");
  assert.deepEqual(calls, [{ text: "She goes home yesterday.", reasons: ["context"] }]);
});
