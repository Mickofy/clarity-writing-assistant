// Learn only grammatical relationships confirmed by an accepted AI edit.
// The saved state contains rule IDs and counts, never draft words or prompts.
const forms = new Map();
for (const row of [
  // Irregular verbs
  "go goes went going", "send sends sent sending", "make makes made making",
  "write writes wrote writing", "buy buys bought buying", "see sees saw seeing",
  "get gets got getting", "take takes took taking", "meet meets met meeting",
  "come comes came coming", "eat eats ate eating", "give gives gave giving",
  "speak speaks spoke speaking", "run runs ran running", "pay pays paid paying",
  "leave leaves left leaving", "find finds found finding", "tell tells told telling",
  "do does did doing", "build builds built building", "bring brings brought bringing",
  "know knows knew knowing", "think thinks thought thinking", "read reads read reading",
  "say says said saying", "hear hears heard hearing", "keep keeps kept keeping",
  "hold holds held holding", "begin begins began beginning", "drive drives drove driving",
  "break breaks broke breaking", "choose chooses chose choosing", "lose loses lost losing",
  "sell sells sold selling", "spend spends spent spending", "teach teaches taught teaching",
  "catch catches caught catching", "feel feels felt feeling", "sleep sleeps slept sleeping",
  "sit sits sat sitting", "stand stands stood standing", "win wins won winning",
  "understand understands understood understanding", "become becomes became becoming",
  "drink drinks drank drinking", "sing sings sang singing", "swim swims swam swimming",
  "fly flies flew flying", "grow grows grew growing", "draw draws drew drawing",
  "show shows showed showing", "fall falls fell falling", "forget forgets forgot forgetting",
  "wear wears wore wearing", "hide hides hid hiding", "set sets set setting",
  "cut cuts cut cutting", "put puts put putting", "let lets let letting",
  "lead leads led leading", "mean means meant meaning", "lend lends lent lending",
  // Regular -e drop verbs
  "receive receives received receiving", "use uses used using", "move moves moved moving",
  "update updates updated updating", "complete completes completed completing",
  "create creates created creating", "share shares shared sharing", "save saves saved saving",
  "change changes changed changing", "close closes closed closing", "decide decides decided deciding",
  "delete deletes deleted deleting", "improve improves improved improving",
  "include includes included including", "invite invites invited inviting",
  "manage manages managed managing", "prepare prepares prepared preparing",
  "provide provides provided providing", "remove removes removed removing",
  "schedule schedules scheduled scheduling", "solve solves solved solving",
  "approve approves approved approving", "configure configures configured configuring",
  "describe describes described describing", "handle handles handled handling",
  "merge merges merged merging", "organize organizes organized organizing",
  "release releases released releasing", "replace replaces replaced replacing",
  "reduce reduces reduced reducing", "resolve resolves resolved resolving", "serve serves served serving",
  // Regular -y -> -ies/-ied verbs
  "reply replies replied replying", "try tries tried trying", "study studies studied studying",
  "apply applies applied applying", "carry carries carried carrying",
  "copy copies copied copying", "modify modifies modified modifying",
  "notify notifies notified notifying", "verify verifies verified verifying",
  // Regular CVC doubling verbs
  "plan plans planned planning", "stop stops stopped stopping", "ship ships shipped shipping",
  "drop drops dropped dropping", "commit commits committed committing",
  "submit submits submitted submitting", "chat chats chatted chatting",
  "debug debugs debugged debugging",
  // Regular plain verbs
  ...("work call check review finish start clean walk talk help visit play ask watch deploy fix open join learn need want look wait stay listen enjoy push pull test install track follow confirm explain request contact mention suggest expect remember".split(" ")
    .map(v => [v, /(?:ch|sh|s|x|z|o)$/.test(v) ? v + "es" : v + "s", v + "ed", v + "ing"].join(" "))),
]) {
  const [base,third,past,progressive] = row.split(" ");
  for (const word of [base,third,past,progressive]) forms.set(word,{base,third,past,progressive});
}

const labels = {
  past:"Past tense with a finished time",
  auxiliary:"Base verb after did, does or a modal",
  progressive:"Continuous tense after am, is or are",
  agreement:"Present tense with a pronoun",
};

function pattern(text) {
  // Restrict inference to one short clause with a known grammatical subject.
  const match = /^(I|we|they|you|he|she|it) (?:(did|didn't|doesn't|don't|will|would|can|could|should|must|am|is|are) )?([a-z]+)((?: [a-z]+){0,8})([.!?]?)$/i.exec(text);
  if (!match) return;
  const [,subject,helper,word,tail,end] = match;
  const verb = forms.get(word);
  if (!verb || /\b(and|but|or|if|that|who|which|when|while|since|before|after|until|because|not|never|tomorrow|next|ago)\b/i.test(tail)) return;
  const singular = /^(he|she|it)$/i.test(subject);
  const finished = / (yesterday|last (night|week|month|year))$/i.test(tail);
  let id, target;
  if (helper) {
    const aux = helper.toLowerCase();
    if (/^(am|is|are)$/.test(aux)) {
      if (finished || aux !== (singular ? "is" : /^i$/i.test(subject) ? "am" : "are") || word !== verb.base) return;
      // A complement can be an adjective, noun or past participle ("it is set").
      // Leave ambiguous readings and stative verbs to the other checkers.
      if (!tail || verb.base === verb.past ||
          /^(open|clean|close|mean|fit|lead|know|understand|need|want|remember|hear|become)$/.test(word)) return;
      if (/^it$/i.test(subject) &&
          !/^(work|go|come|run|grow|fall|move|start|stop|change|improve|fail|wait)$/.test(word)) return;
      id = "progressive";
      target = verb.progressive;
    } else {
      if (word !== verb.third && word !== verb.past) return;
      if (finished && !aux.startsWith("did")) return;
      if (aux === "doesn't" && !singular || aux === "don't" && singular) return;
      id = "auxiliary";
      target = verb.base;
    }
  } else {
    if (word !== verb.base && word !== verb.third) return;
    if (word === verb.past) return;
    id = finished ? "past" : "agreement";
    target = finished ? verb.past : singular ? verb.third : verb.base;
  }
  if (target === word) return;
  const prefix = subject[0].toUpperCase() + subject.slice(1) + " " + (helper ? helper+" " : "");
  return {id,text:prefix+target+tail+end};
}

function infer(before, after) {
  const candidate = pattern(before);
  const normalize = text => text.trim().replace(/[.!]$/, "");
  if (candidate && normalize(candidate.text) === normalize(after)) return candidate.id;
}

function apply(text, learned) {
  const candidate = pattern(text);
  if (candidate && learned[candidate.id] > 0) return candidate;
}

module.exports = {infer, apply, labels};
