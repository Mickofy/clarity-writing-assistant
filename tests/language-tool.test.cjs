const {test} = require("node:test");
const assert = require("node:assert/strict");
const {createLocalChecker, localFirst} = require("../src/local-checker");
const {createLanguageTool, combine} = require("../src/language-tool");

const edit = (start,end,...options) => ({start,end,options,category:"GRAMMAR",rule:"TEST"});

test("LanguageTool applies UTF-16 edits backwards and skips unsafe spans", () => {
  assert.deepEqual(combine("🙂 She go and he run", [edit(7,9,"goes"),edit(17,20,"runs")]),
    {text:"🙂 She goes and he runs",ambiguous:false});
  assert.equal(combine("Hello", [edit(0,5,"Hi"),edit(2,4,"llo")]), null);
  assert.deepEqual(combine("@doins doins", [edit(1,6,"dons"),edit(7,12,"doing","coins")]),
    {text:"@doins doins",ambiguous:true,grammarPending:true});
  assert.equal(combine("Hi", [edit(0,2,"Hi\nBye")]).text, "Hi");
});

test("combine supports collocations, confused words, numeric time spans, safe dual options, and overlapping ignored rules", () => {
  // Active categories beyond GRAMMAR
  assert.equal(
    combine("good in math", [{start:0,end:12,rule:"GOOD_IN_AT",category:"COLLOCATIONS",options:["good at math"]}]).text,
    "good at math",
  );
  assert.equal(
    combine("since two years", [{start:0,end:5,rule:"SINCE_FOR",category:"CONFUSED_WORDS",options:["for"]}]).text,
    "for two years",
  );
  assert.equal(
    combine("some informations", [{start:5,end:17,rule:"INFORMATIONS",category:"NONSTANDARD_PHRASES",options:["information"]}]).text,
    "some information",
  );
  assert.equal(
    combine("Your welcome.", [{start:0,end:4,rule:"YOUR_YOU_RE",category:"TYPOS",options:["You're"]}]).text,
    "You're welcome.",
  );
  // Numeric/time spans including a.m./p.m.
  assert.equal(
    combine("born on 1995", [{start:5,end:7,rule:"PREPOSITION_TIME",category:"GRAMMAR",options:["in"]}]).text,
    "born in 1995",
  );
  assert.equal(
    combine("wake up on 7:00 a.m.", [{start:8,end:20,rule:"PREPOSITION_TIME",category:"GRAMMAR",options:["at 7:00 a.m."]}]).text,
    "wake up at 7:00 a.m.",
  );
  // Ignored STYLE match overlapping an active GRAMMAR match must NOT abort combine()
  assert.deepEqual(combine("good in math", [
    {start:0,end:12,rule:"GOOD_IN_AT",category:"COLLOCATIONS",options:["good at math"]},
    {start:5,end:7,rule:"SOME_STYLE_RULE",category:"STYLE",options:["at"]},
  ]), {text:"good at math", ambiguous:false});
  // Dual-option modal contraction equivalence
  assert.equal(
    combine("I could of done it.", [{start:2,end:10,rule:"MODAL_OF",category:"TYPOS",options:["could have","could've"]}]).text,
    "I could have done it.",
  );
  // Dual-option minimal preposition fix preserving head word
  assert.equal(
    combine("responsible of this", [{start:0,end:14,rule:"RESPONSIBLE_OF_FOR",category:"COLLOCATIONS",options:["responsible for","in charge of"]}]).text,
    "responsible for this",
  );
  assert.equal(
    combine("comprises of five", [{start:0,end:12,rule:"COMPRISED_OF",category:"TYPOS",options:["comprises","consists of"]}]).text,
    "comprises five",
  );
  // Cross-engine grammarCandidates agreement (sub-span)
  assert.equal(
    combine(
      "Let us discuss about the project.",
      [{start:7,end:24,rule:"MENTION_ABOUT",category:"COLLOCATIONS",options:["discuss the","talk about the"]}],
      [],
      [{start:7,end:20,word:"discuss about",first:"discuss"}],
    ).text,
    "Let us discuss the project.",
  );
  // Unresolved active collocation marks grammarPending
  assert.deepEqual(
    combine("foo bar", [{start:0,end:7,rule:"SOME_COLLOC",category:"COLLOCATIONS",options:["baz qux","quux corge"]}]),
    {text:"foo bar", ambiguous:true, grammarPending:true},
  );
  // Sentence-start title-case spelling consensus requires commonWord + Harper candidate
  assert.deepEqual(
    combine(
      "Todey is good.",
      [{start:0,end:5,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["Today","Soda"],commonWord:true}],
      [{start:0,word:"Todey",first:"Today",sentenceStart:true}],
    ),
    {text:"Today is good.", ambiguous:false},
  );
  // Without commonWord (e.g., proper name suggestion like "Mick"), leave unchanged and clean
  assert.deepEqual(
    combine(
      "Micko is here.",
      [{start:0,end:5,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["Mick","Micro"]}],
      [{start:0,word:"Micko",first:"Mick",sentenceStart:true}],
    ),
    {text:"Micko is here.", ambiguous:false},
  );
  // Without Harper candidate (e.g., "Vercel" -> "Tercel"), leave unchanged and clean
  assert.deepEqual(
    combine(
      "Vercel deployed.",
      [{start:0,end:6,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["Tercel"],commonWord:true}],
      [],
    ),
    {text:"Vercel deployed.", ambiguous:false},
  );
  // Mid-sentence title-case is never auto-corrected
  assert.deepEqual(
    combine(
      "Hi Todey",
      [{start:3,end:8,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["Today"],commonWord:true}],
      [{start:3,word:"Todey",first:"Today",sentenceStart:true}],
    ),
    {text:"Hi Todey", ambiguous:false},
  );
  // 4-letter adjacent transposition consensus
  assert.deepEqual(
    combine(
      "open flie",
      [{start:5,end:9,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["file","flied"]}],
      [{start:5,word:"flie",first:"file"}],
    ),
    {text:"open file", ambiguous:false},
  );
  // Non-transposition 4-letter typo or missing candidate stays untouched
  assert.deepEqual(
    combine(
      "open fyle",
      [{start:5,end:9,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["file"]}],
      [{start:5,word:"fyle",first:"file"}],
    ),
    {text:"open fyle", ambiguous:false},
  );
  assert.deepEqual(
    combine(
      "open flie",
      [{start:5,end:9,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["file"]}],
      [],
    ),
    {text:"open flie", ambiguous:false},
  );
  // Custom dictionary words skip spelling matches
  assert.deepEqual(
    combine(
      "I saw a florb.",
      [{start:8,end:13,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["flora"]}],
      [], [], ["florb"],
    ),
    {text:"I saw a florb.", ambiguous:false},
  );
  // PAST_TENSE_MISMATCH sets tenseMismatch without marking ambiguous/ltChoices
  assert.deepEqual(
    combine(
      "She goes to school yesterday.",
      [{start:4,end:8,rule:"PAST_TENSE_MISMATCH",category:"GRAMMAR",options:[]}],
    ),
    {text:"She goes to school yesterday.", ambiguous:false, tenseMismatch:true},
  );
  // Single-option distant MORFOLOGIK_RULE_EN_US spelling guess (edit distance > 1) is flagged ambiguous
  assert.deepEqual(
    combine(
      "check xyzzy",
      [{start:6,end:11,rule:"MORFOLOGIK_RULE_EN_US",category:"TYPOS",options:["fizzy"]}],
    ),
    {text:"check xyzzy", ambiguous:true},
  );
});

test("only shared, nearby first spelling choices at the same offset are trusted", () => {
  const match = {...edit(0,5,"today","soda"), rule:"MORFOLOGIK_RULE_EN_US", category:"TYPOS"};
  const candidate = {start:0, word:"todey", first:"today"};
  assert.equal(combine("todey", [match], [candidate]).text,"today");
  for (const mismatch of [{first:"toddy"},{start:1},{word:"todya"}]) {
    assert.equal(combine("todey",[match],[{...candidate,...mismatch}]).ambiguous,true);
  }
  assert.equal(combine("todey",[{...match,options:["money","day"]}],[{...candidate,first:"money"}]).ambiguous,true);
  assert.equal(combine("todey",[match]).ambiguous,true);
});

test("stale checks never escalate after LanguageTool or revalidation", async () => {
  for (const stage of ["second","verify"]) {
    let fresh = true;
    const check = localFirst({
      analyze:async text => {
        if (text === "B" && stage === "verify") fresh = false;
        return {text,needsAI:true};
      },
      secondPass:async () => {
        if (stage === "second") fresh = false;
        return [edit(0,1,"B")];
      },
      localOnly:()=>false, remote:()=>assert.fail("stale request"), countLocal:()=>assert.fail(),
    });
    assert.equal(await check("A",()=>fresh),undefined);
  }
});

test("helper failure preserves Harper and local-only settings", async () => {
  const check = localFirst({
    analyze:async ()=>({text:"I am here",needsAI:true}),
    secondPass:async ()=>{throw Error("offline");},
    localOnly:()=>true, remote:()=>assert.fail(), countLocal:()=>{},
  });
  assert.equal((await check("i am here")).result.text, "I am here");
});

test("real offline engines resolve extra grammar cases before AI", {timeout:60000}, async t => {
  const lt = createLanguageTool();
  if (lt.status() === "missing") return t.skip("Optional runtime absent. Run npm run setup:grammar on Windows x64.");
  const harper = createLocalChecker();
  t.after(()=>{lt.stop();harper.stop();});
  lt.start();
  while (lt.status() === "starting") await new Promise(resolve=>setTimeout(resolve,100));
  assert.equal(lt.status(),"ready");
  const calls = [];
  const fs = require("node:fs");
  const {createUsage} = require("../src/usage");
  const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"clarity-learning-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const reopen = () => createUsage(dir, {}, () => {});
  let usage = reopen();
  const check = localFirst({
    learnedEdit:text=>usage.suggest(text),
    analyze:harper.analyze, secondPass:lt.check, localOnly:()=>false, countLocal:()=>{},
    remote:async (text,reasons) => {calls.push({text,reasons});return {ok:true,result:{text}};},
  });
  const examples = [
    ["I have went to the store.", "I have gone to the store."],
    ["I am go to the store.", "I am going to the store."],
    ["I look forward to hear from you.", "I look forward to hearing from you."],
    ["She has been working here since two years.", "She has been working here for two years."],
    ["I went to to town.", "I went to town."],
    ["He did not went there.", "He did not go there."],
    ["We was here.", "We were here."],
    ["Thanks, Micko!", "Thanks, Micko!"],
    ["This is a test. Please let me know if you would like to schedule a meeting next week."],
  ];
  let previouslyRemote = 0;
  for (const [text,expected=text] of examples) {
    if ((await harper.analyze(text)).needsAI) previouslyRemote++;
    const result = await check(text);
    assert.equal(result.result.text, expected, text);
    assert.ok(result.local, text);
  }
  for (const [text, expected] of [
    ["can you clean up these mess?", "Can you clean up this mess?"],
    ["Can you clean up these mess in the kitchen?", "Can you clean up this mess in the kitchen?"],
    ["Can you review those old file?", "Can you review that old file?"],
    ["Can you review this documents?", "Can you review these documents?"],
    ["These file are ready.", "These files are ready."],
    ["These file is ready.", "This file is ready."],
    ["I saw this children.", "I saw these children."],
    ["Can you fix these report and those error?", "Can you fix this report and that error?"],
    ["I have went to these store.", "I have gone to this store."],
    ["Can you clean up these mess? I have went home.", "Can you clean up this mess? I have gone home."],
    ["how are you todey?", "How are you today?"],
    ["How are you todey?", "How are you today?"],
    ["I will see you todya.", "I will see you today."],
    ["🙂 We was here todey?", "🙂 We were here today?"],
  ]) {
    const result = await check(text);
    assert.equal(result.result.text, expected, text);
    assert.ok(result.local, text);
  }
  for (const [text, expected] of [
    // Prepositions - time
    ["I will meet you in Monday.", "I will meet you on Monday."],
    ["Let us meet at Monday.", "Let us meet on Monday."],
    ["I was born on 1995.", "I was born in 1995."],
    ["We will meet on January.", "We will meet in January."],
    ["The conference is at March.", "The conference is in March."],
    ["The deadline is in March 15.", "The deadline is on March 15."],
    ["The deadline is at March 15.", "The deadline is on March 15."],
    ["The party is in July 4th.", "The party is on July 4th."],
    ["She arrived on 5pm.", "She arrived at 5pm."],
    ["I wake up on 7:00 AM.", "I wake up at 7:00 AM."],
    ["I wake up on 7:00 a.m.", "I wake up at 7:00 a.m."],
    ["Let's meet on noon.", "Let's meet at noon."],
    ["Let's meet in midnight.", "Let's meet at midnight."],
    ["We go there on the morning.", "We go there in the morning."],
    ["We meet on the afternoon.", "We meet in the afternoon."],
    ["I work in night.", "I work at night."],
    ["I will see you in the weekend.", "I will see you on the weekend."],
    ["I have lived here since 3 years.", "I have lived here for 3 years."],
    ["We have been friends for 2019.", "We have been friends since 2019."],
    // Prepositions - place / movement
    ["I am going at school.", "I am going to school."],
    ["She went at the store.", "She went to the store."],
    ["I went to home.", "I went home."],
    ["She came to home late.", "She came home late."],
    ["He went to abroad.", "He went abroad."],
    ["Let's go to upstairs.", "Let's go upstairs."],
    ["I arrived to the airport.", "I arrived at the airport."],
    ["We arrived to London.", "We arrived in London."],
    ["I am in home.", "I am at home."],
    ["I entered into the room.", "I entered the room."],
    ["We reached at the office.", "We reached the office."],
    ["Get off from the bus.", "Get off the bus."],
    ["I live on New York.", "I live in New York."],
    // Prepositions - verb / adjective collocations
    ["Let us discuss about the project.", "Let us discuss the project."],
    ["I explained about the problem.", "I explained the problem."],
    ["She described about the plan.", "She described the plan."],
    ["We emphasized on quality.", "We emphasized quality."],
    ["Please reply my email.", "Please reply to my email."],
    ["I am waiting you here.", "I am waiting for you here."],
    ["Please listen me carefully.", "Please listen to me carefully."],
    ["He married with Sarah.", "He married Sarah."],
    ["He is married with a doctor.", "He is married to a doctor."],
    ["He requested for more time.", "He requested more time."],
    ["She contacted with the client.", "She contacted the client."],
    ["I need to cope up with the stress.", "I need to cope with the stress."],
    ["It depends of the weather.", "It depends on the weather."],
    ["I am interested on this job.", "I am interested in this job."],
    ["I am interested about the role.", "I am interested in the role."],
    ["She is good in math.", "She is good at math."],
    ["He is good in coding.", "He is good at coding."],
    ["I am afraid from spiders.", "I am afraid of spiders."],
    ["I am scared from heights.", "I am scared of heights."],
    ["She is proud for her work.", "She is proud of her work."],
    ["He is responsible of this task.", "He is responsible for this task."],
    ["It is similar with mine.", "It is similar to mine."],
    ["She is allergic for peanuts.", "She is allergic to peanuts."],
    ["He is angry on me.", "He is angry at me."],
    ["I agree to you.", "I agree with you."],
    ["I apologize about the delay.", "I apologize for the delay."],
    ["She is fond on music.", "She is fond of music."],
    ["I prefer coffee than tea.", "I prefer coffee to tea."],
    ["According with the report, sales grew.", "According to the report, sales grew."],
    ["Congratulations for your promotion!", "Congratulations on your promotion!"],
    ["This consists from three parts.", "This consists of three parts."],
    ["The team comprises of five people.", "The team comprises five people."],
    ["Despite of the rain, we went out.", "Despite the rain, we went out."],
    ["I am awaiting for your reply.", "I am awaiting your reply."],
    ["Please ask to him.", "Please ask him."],
    ["He is jealous from his brother.", "He is jealous of his brother."],
    ["I am aware about the issue.", "I am aware of the issue."],
    ["He was accused for stealing.", "He was accused of stealing."],
    // Prepositions - gerunds
    ["Before to leave, call me.", "Before leaving, call me."],
    ["Instead of go there, stay here.", "Instead of going there, stay here."],
    ["Thank you for help me.", "Thank you for helping me."],
    ["I am tired to wait.", "I am tired of waiting."],
    // Additional high-accuracy grammar errors
    ["There is many people here.", "There are many people here."],
    ["There is too many people.", "There are too many people."],
    ["Everyone are ready.", "Everyone is ready."],
    ["One of my friend is here.", "One of my friends is here."],
    ["I have been work here for two years.", "I have been working here for two years."],
    ["Their going home.", "They're going home."],
    ["He told that he was busy.", "He said that he was busy."],
    ["He made me to cry.", "He made me cry."],
    ["Please find attach the file.", "Please find attached the file."],
    ["I could of done it.", "I could have done it."],
    ["Your welcome.", "You're welcome."],
    ["Its a nice day.", "It's a nice day."],
    ["I have two childs.", "I have two children."],
    ["I need some informations.", "I need some information."],
    ["I am agree with you.", "I agree with you."],
    ["He is more taller than me.", "He is taller than me."],
    ["This is the most easiest way.", "This is the easiest way."],
    ["She can swims fast.", "She can swim fast."],
    ["Let him to go.", "Let him go."],
    // Capitalized sentence-start typos (fixes + dual-engine consensus)
    ["Todey is a good day.", "Today is a good day."],
    ["Hi! Todey is a good day.", "Hi! Today is a good day."],
    ["Wroking late tonight.", "Working late tonight."],
    ["Sendign the link now.", "Sending the link now."],
    ["Checkign the logs.", "Checking the logs."],
    ["Forgoten to attach it.", "Forgotten to attach it."],
    ["Actualy, I think we should wait.", "Actually, I think we should wait."],
    ["Probaly we can meet later.", "Probably we can meet later."],
    ["Basicaly it works fine.", "Basically it works fine."],
    ["Finaly finished the task.", "Finally finished the task."],
    ["Pleaes send me the link.", "Please send me the link."],
    ["Thnaks for the update.", "Thanks for the update."],
    ["Sory for the late reply.", "Sorry for the late reply."],
    ["Helo everyone!", "Hello everyone!"],
    ["Wrok is going well.", "Work is going well."],
    ["Fomr what I saw, it looks good.", "From what I saw, it looks good."],
    ["Thsi looks great.", "This looks great."],
    ["Waht do you think?", "What do you think?"],
    ["Febuary is short.", "February is short."],
    ["Wensday works for me.", "Wednesday works for me."],
    // Short, medium & 4-letter transposition typos
    ["I will sned the email soon.", "I will send the email soon."],
    ["Please hlep me with thsi.", "Please help me with this."],
    ["I wnat to knwo mroe about it.", "I want to know more about it."],
    ["Please open the flie.", "Please open the file."],
    ["It is diffrent from last tiem.", "It is different from last time."],
    ["I realy appreciate your hlep.", "I really appreciate your help."],
    ["The busines is growing.", "The business is growing."],
    ["We need more infomation.", "We need more information."],
    // Homophones (context-aware)
    ["We met in there office.", "We met in their office."],
    ["They're car is parked outside.", "Their car is parked outside."],
    ["Their is a problem.", "There is a problem."],
    ["Your going to love it.", "You're going to love it."],
    ["I think your right.", "I think you're right."],
    ["I received you're email.", "I received your email."],
    ["Thanks for you're help.", "Thanks for your help."],
    ["Its been a long day.", "It's been a long day."],
    ["Its not working.", "It's not working."],
    ["The dog wagged it's tail.", "The dog wagged its tail."],
    ["This is better then that.", "This is better than that."],
    ["It is to late.", "It is too late."],
    ["That is to much work.", "That is too much work."],
    // Irregular past participles & was/were progressives
    ["I have saw that movie.", "I have seen that movie."],
    ["She has wrote the report.", "She has written the report."],
    ["We have did our best.", "We have done our best."],
    ["He has took the keys.", "He has taken the keys."],
    ["She was go to the office.", "She was going to the office."],
    ["They were work on the bug.", "They were working on the bug."],
    // Spacing polish
    ["Hello,world.", "Hello, world."],
    ["We  were  here.", "We were here."],
    // Valid past tense / conjunctions / longer paragraph (stay local, 0 AI calls)
    ["I finished the report yesterday.", "I finished the report yesterday."],
    ["Although it rained, we shipped on time.", "Although it rained, we shipped on time."],
    ["We reviewed the updated proposal with the team this morning and agreed on every single deadline before sharing the final summary with the client for approval, so everything is ready for the launch next week and we can move ahead right away.", "We reviewed the updated proposal with the team this morning and agreed on every single deadline before sharing the final summary with the client for approval, so everything is ready for the launch next week and we can move ahead right away."],
  ]) {
    const result = await check(text);
    assert.equal(result.result.text, expected, text);
    assert.ok(result.local, text);
  }
  for (const text of [
    "Can you clean up these messes?", "These mess up my schedule.", "Do these work?",
    "Do you know if these work?", "I know that dogs bark.", "I saw these sheep.",
    "These file formats are good.", "These people work.", "I need these to work.",
    "I entered into an agreement with them.",
    "Wait a minute, please.",
    "She is good in a crisis.",
    "He is married with two kids.",
    "She is going at full speed.",
    "It happened on the morning of July 4th.",
    "I agree to the terms.",
    "He was told that he was busy.",
    "Does anyone have a question?",
    "Their singing was beautiful.",
    "He made a request for more time.",
    "I am in contact with the client.",
    "She is tired from working all day.",
    "One of my friend requests was accepted.",
    "I will meet you at the weekend.",
    "This is different than what we expected.",
    "I have prepared the report for 2026.",
    "I went to his home.",
    "I went to the home office.",
    "Put the numbers in the table.",
    // Proper nouns, acronyms, and tech terms
    "Micko is here.",
    "Micko sent the update.",
    "Vercel deployed the branch.",
    "Supabase handles auth.",
    "LangChain is popular.",
    "Antigravity is fast.",
    "Zustand manages state.",
    "Kowalski wrote about UI.",
    "Send HELO to the server.",
    "Use uint for positive values.",
    // Homophone & spacing guards
    "They're friends.",
    "Raise your right hand.",
    "Enjoy your free trial.",
    "Thanks for your kind words.",
    "I want to close the window.",
    "Go to high school.",
    "I gave it to good friends.",
    "Its good reputation grew.",
    "We paid 1,000 dollars.",
    // Passive infinitive, collective nouns, mandative subjunctive, and audited false-positive guards
    "When are they recommended to be used?",
    "He is one of the team.",
    "She is one of the family.",
    "You are one of the crew.",
    "I met one of my friend's brothers.",
    "I suggest he go now.",
    "I demand she stop.",
    "Thanks for the reply you sent.",
    "Sorry for the wait you experienced.",
    "Wait you already sent it?",
    "Pull request for the auth fix.",
    "Feature request for dark mode.",
    "API requests for user data.",
    "The changes requested for review are ready.",
    "She was contacted with an offer.",
    "The report on January was helpful.",
    "The price starts at 2000.",
    "We met at 2025 Main Street.",
    "Count on April for the slides.",
    "We have been waiting for 2026.",
    "We have been preparing for 2026.",
    "I work on night 1 of the rollout.",
    "She works in home-based care.",
    "We are going live on France 24.",
    "She made us proud for years.",
    "He sounded angry on the phone.",
    "People are angry on Twitter.",
    "I prefer anything other than that.",
    "Call me right after to let me know.",
    "Let us meet right before to review the slides.",
    "If someone were here, they would help.",
    "We were not told that we needed to register.",
    "I told that guy yesterday.",
    "He told that story three times.",
    "Wait in there while I check.",
    "Your right to vote matters.",
    "Your kind of music is relaxing.",
    "The company improved its time to market.",
    "The team changed its working hours.",
    "He did better then than now.",
    "This leads to much better performance.",
    "It applies to many users.",
    "We sent emails to many clients.",
    "The site was live yesterday.",
    "The servers were live.",
    "All I wanted was sleep.",
    "That was work, not fun.",
  ]) assert.equal((await check(text)).result.text, text, "false positive: " + text);
  t.diagnostic("Harper-only referrals on the first nine examples: " + previouslyRemote);
  assert.ok(previouslyRemote >= 5);
  assert.deepEqual(calls,[]);
  for (const text of ["She go to school yesterday.", "how are you doins"]) await check(text);
  assert.deepEqual(calls.map(item=>item.text),["She go to school yesterday.", "how are you doins"]);
  assert.deepEqual(calls[0].reasons, ["context"]);
  assert.deepEqual(calls[1].reasons, ["spelling","ltChoices"]);
  usage.accept(calls[0].text, "She went to school yesterday.", false, true);
  usage = reopen();
  assert.equal((await check("They send the invoice last week.")).result.text,"They sent the invoice last week.");
  assert.equal((await check("I buy a laptop yesterday.")).result.text,"I bought a laptop yesterday.");
  assert.equal(calls.length,2);
  await check("They send the invoice todeys yesterday.");
  assert.equal(calls.length,3);
  assert.equal(calls[2].text,"They send the invoice todeys yesterday.");
  usage.forgetPatterns();
  await check("I buy a laptop yesterday.");
  assert.equal(calls.length,4);

  // Uncertain/ambiguous grammar must escalate to AI without corrupting text locally
  const escalations = [];
  const checkEscalate = localFirst({
    analyze: harper.analyze,
    secondPass: lt.check,
    localOnly: () => false,
    countLocal: () => {},
    remote: async (text, reasons) => {
      escalations.push({ text, reasons });
      return { ok: true, local: false, result: { text } };
    },
  });
  for (const text of [
    "when are they recommended to use and give me an example.",
    "The file has been save.",
    "The file has been update.",
    "The bug has been fix.",
    "The API has been use.",
    "Please let me know what do you think.",
    "Can you tell me where is the file?",
    "Although it was raining, but we went out.",
    "Because it was late, so we left.",
    "I used to waking up early.",
    "Everybody know that.",
  ]) {
    const res = await checkEscalate(text);
    assert.equal(res.local, false, "expected AI escalation for: " + text);
    assert.equal(res.result.text, text, "must not corrupt before AI: " + text);
  }
  assert.equal(escalations.length, 11);

  const checkOffline = localFirst({
    analyze: harper.analyze,
    secondPass: lt.check,
    localOnly: () => true,
    countLocal: () => {},
    remote: () => assert.fail("unexpected remote call in local-only mode"),
  });
  const offlineRec = await checkOffline("when are they recommended to use and give me an example.");
  assert.equal(offlineRec.local, true);
  assert.equal(offlineRec.partial, true);
  assert.equal(offlineRec.result.text, "When are they recommended to use and give me an example.");

  for (const text of [
    "I heard you're manager now.",
    "He's broke.",
  ]) {
    const off = await checkOffline(text);
    assert.equal(off.local, true, text);
    assert.equal(off.result.text, text, "local-only must not corrupt: " + text);
    const esc = await checkEscalate(text);
    assert.equal(esc.local, false, "expected AI escalation for: " + text);
    assert.equal(esc.result.text, text, "must not corrupt before AI: " + text);
  }

  lt.stop();
  assert.equal(lt.status(),"idle");
});

test("concurrent LanguageTool check calls serialize and drop stale queued jobs", async () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const cp = require("node:child_process");
  const { EventEmitter } = require("node:events");
  const { PassThrough } = require("node:stream");

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "clarity-lt-queue-"));
  fs.mkdirSync(path.join(tempRoot, "jdk-21.0.13.1+2", "bin"), { recursive: true });
  fs.mkdirSync(path.join(tempRoot, "LanguageTool-6.6", "libs"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "jdk-21.0.13.1+2", "bin", "java.exe"), "");
  fs.writeFileSync(path.join(tempRoot, "LanguageTool-6.6", "libs", "languagetool-core.jar"), "");

  const fakeChild = new EventEmitter();
  fakeChild.stdout = new PassThrough();
  fakeChild.stdin = new PassThrough();
  const received = [];
  fakeChild.stdin.on("data", (chunk) => {
    received.push(JSON.parse(chunk.toString().trim()));
  });
  fakeChild.kill = () => fakeChild.stdout.end();

  const origSpawn = cp.spawn;
  cp.spawn = () => fakeChild;
  try {
    delete require.cache[require.resolve("../src/language-tool")];
    const { createLanguageTool: makeLT } = require("../src/language-tool");
    const lt = makeLT({ root: tempRoot });
    lt.start();
    fakeChild.stdout.write("READY\n");
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(lt.status(), "ready");

    let stale = true;
    const p1 = lt.check("first");
    const p2 = lt.check("second-stale", () => stale);
    const p3 = lt.check("third");
    stale = false;

    assert.deepEqual(received, ["first"]);
    fakeChild.stdout.write(JSON.stringify([{ ok: 1 }]) + "\n");
    assert.deepEqual(await p1, [{ ok: 1 }]);
    assert.equal(await p2, null);
    assert.deepEqual(received, ["first", "third"]);
    fakeChild.stdout.write(JSON.stringify([{ ok: 3 }]) + "\n");
    assert.deepEqual(await p3, [{ ok: 3 }]);
    lt.stop();
  } finally {
    cp.spawn = origSpawn;
    delete require.cache[require.resolve("../src/language-tool")];
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
