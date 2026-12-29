// Keep the dictionary and WebAssembly work off Electron's main thread.
const { parentPort } = require("node:worker_threads");
const fixes = new Map(Object.entries({
  im: "I'm", ive: "I've", dont: "don't", cant: "can't", didnt: "didn't",
  doesnt: "doesn't", isnt: "isn't", arent: "aren't", wasnt: "wasn't",
  couldnt: "couldn't", wouldnt: "wouldn't", shouldnt: "shouldn't",
  havent: "haven't", hasnt: "hasn't", youre: "you're", theyre: "they're",
  thats: "that's", whats: "what's", whos: "who's", theres: "there's",
  heres: "here's", shes: "she's", weve: "we've", youve: "you've",
  theyve: "they've", youll: "you'll", theyll: "they'll", couldve: "could've",
  wouldve: "would've", shouldve: "should've", mustve: "must've",
  werent: "weren't", hadnt: "hadn't", mustnt: "mustn't",
  teh: "the", recieved: "received", recieve: "receive", definately: "definitely",
  tommorow: "tomorrow", seperate: "separate", becuase: "because", thier: "their",
  adress: "address", mesage: "message", thnak: "thank", alot: "a lot",
  occured: "occurred", untill: "until", wierd: "weird", accomodate: "accommodate",
  acheive: "achieve", beleive: "believe", calender: "calendar", commitee: "committee",
  enviroment: "environment", goverment: "government", immediatly: "immediately",
  independant: "independent", neccessary: "necessary", occurence: "occurrence",
  recomend: "recommend", refered: "referred", succesful: "successful",
  truely: "truly", writting: "writing",
  // High-frequency short keyboard typos (3-4 letters)
  adn: "and", ahve: "have", cna: "can", fomr: "from", helo: "hello",
  hlep: "help", hvae: "have", jsut: "just", knwo: "know", liek: "like",
  lkie: "like", maek: "make", mkae: "make", mroe: "more", nmae: "name",
  olny: "only", saem: "same", sned: "send", soem: "some", sory: "sorry",
  taht: "that", tahn: "than", tehm: "them", tehy: "they", thsi: "this",
  tiem: "time", tihs: "this", vrey: "very", waht: "what", wehn: "when",
  whne: "when", whta: "what", wiht: "with", wnat: "want", wokr: "work",
  wrok: "work", yaer: "year", yuo: "you", yuor: "your",
  // High-frequency medium/long typos
  chekc: "check", pleaes: "please", plase: "please", thnaks: "thanks",
  thansk: "thanks", actualy: "actually", probaly: "probably",
  basicaly: "basically", finaly: "finally", especialy: "especially",
  usualy: "usually", usally: "usually", realy: "really", diffrent: "different",
  busines: "business", buisness: "business", infomation: "information",
  intrested: "interested", availble: "available", importnat: "important",
  documnet: "document", projcet: "project", problme: "problem",
  exmaple: "example", questoin: "question", answre: "answer",
  scheudle: "schedule", meetign: "meeting", pasword: "password",
  foward: "forward", unecessary: "unnecessary", febuary: "February",
  wensday: "Wednesday", wednsday: "Wednesday", thrusday: "Thursday",
  tuesady: "Tuesday", tomorow: "tomorrow", tommorrow: "tomorrow",
  yestarday: "yesterday", yesterady: "yesterday", recieving: "receiving",
  belive: "believe", achive: "achieve", begining: "beginning",
  collegue: "colleague", colleage: "colleague", comming: "coming",
  completly: "completely", concious: "conscious", curiousity: "curiosity",
  decison: "decision", definitly: "definitely", developement: "development",
  disapoint: "disappoint", disapointed: "disappointed", embarass: "embarrass",
  existance: "existence", experiance: "experience", explaination: "explanation",
  familar: "familiar", foriegn: "foreign", freind: "friend", freinds: "friends",
  gaurantee: "guarantee", grammer: "grammar", greatful: "grateful",
  happend: "happened", knowlege: "knowledge", liason: "liaison",
  maintenence: "maintenance", millenium: "millennium", mispell: "misspell",
  necesary: "necessary", noticable: "noticeable", occassion: "occasion",
  occuring: "occurring", oppertunity: "opportunity", paralel: "parallel",
  particulary: "particularly", persistant: "persistent", peice: "piece",
  posession: "possession", prefered: "preferred", priviledge: "privilege",
  profesional: "professional", pronounciation: "pronunciation",
  publically: "publicly", reccomend: "recommend", refering: "referring",
  relevent: "relevant", religous: "religious", rememeber: "remember",
  repitition: "repetition", resistence: "resistance",
  responsiblity: "responsibility", restaraunt: "restaurant", rythm: "rhythm",
  secratary: "secretary", seperated: "separated", serivce: "service",
  similiar: "similar", sinceerly: "sincerely", speach: "speech",
  sucessful: "successful", suprise: "surprise", suprised: "surprised",
  togehter: "together", togather: "together", unfortunatly: "unfortunately",
  vaccum: "vacuum",
}));
const TECH_SHORT_WORDS = new Set([
  "uint", "pnpm", "tmux", "nvim", "wasm", "json", "yaml", "http", "html",
  "toml", "repo", "vite", "grep", "sudo", "wget", "enum", "bool", "noop",
  "gzip", "argc", "argv", "uuid", "utf8", "ipv4", "ipv6", "cors", "csrf",
  "oidc", "saml", "grpc", "mqtt", "amqp", "smtp", "imap", "pop3", "dhcp",
  "cidr", "vlan", "hmac", "hkdf",
]);
const COLLECTIVE_NOUNS = new Set([
  "team", "family", "group", "crew", "gang", "crowd", "audience", "committee",
  "board", "class", "couple", "pair", "bunch", "set", "batch", "pack", "herd",
  "flock", "jury", "council", "party", "band", "cast", "squad", "club",
  "company", "department", "unit", "division", "rest", "lot", "majority",
  "minority", "staff", "public", "government", "army", "fleet", "league",
  "union", "guild", "clan", "tribe", "panel", "cabinet", "bench", "choir",
  "orchestra", "troupe", "faculty", "firm", "agency", "office", "community",
  "society", "generation", "population", "series", "species",
]);
const MANDATIVE_BEFORE_RE = /\b(?:suggest|suggests|suggested|recommend|recommends|recommended|insist|insists|insisted|demand|demands|demanded|request|requests|requested|require|requires|required|propose|proposes|proposed|ask|asks|asked|urge|urges|urged|advise|advises|advised|prefer|prefers|preferred|vital|essential|important|necessary|imperative|crucial)\s+(?:that\s+)?(?:(?:he|she|it|they|we|you|I)\s+)?$/i;
const CLAUSE_VERB_BEFORE_RE = /\b(?:heard|think|thought|know|knew|said|say|says|told|believe|guess|hope|mean|sure|glad|happy|sorry|afraid|notice|noticed|see|saw|found|realized|realised|assume|assumed|suppose|supposed)\s+$/i;
const SENTENCE_START_RE = /(?:^\s*(?:[\p{Extended_Pictographic}\uFE0F\u200D]+\s+)?$|[.!?]["'”’)]*\s+$)/u;

function isSentenceStart(text, start) {
  return SENTENCE_START_RE.test(text.slice(0, start));
}

function isAdjacentTransposition(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || a === b) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i + 1 < a.length && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}
const rules = new Set([
  "PronounInflectionBe", "PronounVerbAgreement", "AnA",
  "CapitalizePersonalPronouns", "The", "SentenceCapitalization",
  "InterestedIn", "DependOf", "Discuss", "AwareOf", "AccuseOf", "JealousOf",
  "AskNoPreposition", "LetToDo", "DespiteOf", "ModalOf", "BeAgree",
  "RegularIrregulars", "MassNouns", "AdjectiveDoubleDegree", "OneOfTheSingular",
  "PronounContraction", "UseToUsedTo",
]);
const sensitiveToken = /(?:https?:\/\/|www\.|\S*[@#]|\S*[_/\\=]|\x60)\S*/i;

function prepare(text, ignoredWords = new Set()) {
  const normalized = text.replace(/\S+/gu, token => {
    if (sensitiveToken.test(token)) return token;
    return token
      .replace(/(?<=[A-Za-z]),(?=[A-Za-z])/g, ", ")
      .replace(/^[a-z]+(?=[.,!?;:]*$)/i, word => {
        if (word === "i") return "I";
        if (ignoredWords.has(word.toLowerCase())) return word;
        const replacement = fixes.get(word.toLowerCase());
        if (!replacement || word === word.toUpperCase()) return word;
        return /^[A-Z]/.test(word) ? replacement[0].toUpperCase()+replacement.slice(1) : replacement;
      });
  });
  return normalized
    .replace(/(?<=\S) {2,}(?=\S)/g, " ")
    .replace(/^(we|they|you|he|she|it|please|hello|hi|how|what|where|when|why|can|could|thanks|thank|this|that|the|is|are|do|did|my|our|your|their|his|her|there|here|let|sorry|sure|yes|no|just|also|good|great|happy|hope|does|was|were|has|have|had|would|should|will|may|might|if|every|everyone|everybody|someone|somebody|anyone|anybody|nobody|nothing|something|all|both|each|many|most|some|one|after|before|while|because|although|since|despite|instead|without)(?=(?:'[a-z]+)?(?:\s|[,.!?](?:\s|$)|$))/,
      word => word[0].toUpperCase() + word.slice(1))
    .replace(/(?<=\b(?:i|you|he|she|we|they|it) )(will|would|can|could|should|must) (check|send|work|help|need|make|give|call|take|start|finish|confirm|update|review|let|look|share|go|do)(s|es)\b/gi,
      (phrase, modal, verb, suffix) => {
        if (verb !== verb.toLowerCase() || ["go","do"].includes(verb) !== (suffix === "es")) return phrase;
        return modal + " " + verb;
      });
}

async function analyze(linter, original, ignoredWords = new Set()) {
  const text = prepare(original, ignoredWords);
  let corrected = text;
  const edits = [];
  const spelling = [];
  const spellingWords = new Set();
  const candidates = [];
  const reasons = new Set();
  const results = await linter.organizedLints(text, {language:"plaintext"});
  for (const [rule, lints] of Object.entries(results)) {
    for (const lint of lints) {
      const span = lint.span();
      const suggestions = lint.suggestions();
      try {
        const {start, end} = span;
        const word = lint.get_problem_text();
        if (text.slice(start, end) !== word) {
          reasons.add("unsafeEdit");
          continue;
        }
        const token = text.slice(0,start).split(/\s/).at(-1) + word +
          text.slice(end).split(/\s/)[0];
        if (sensitiveToken.test(token)) continue;
        if (rule === "AnA" && /^[ap]\.m\.?[.,!?;:]*$/i.test(token)) continue;
        // Harper's GoodAt flags valid idioms like "good in a crisis"; YourPredicateAdjective flags "your kind words".
        // LanguageTool + ClarityGrammar handle both accurately.
        if (rule === "GoodAt" || rule === "YourPredicateAdjective") continue;
        if (rule === "OneOfTheSingular" && (COLLECTIVE_NOUNS.has(word.toLowerCase()) || /^['’]/.test(text.slice(end)))) continue;
        if (rule === "PronounVerbAgreement" && MANDATIVE_BEFORE_RE.test(text.slice(0, start))) continue;
        if (rule === "PronounContraction" && /^you['’]re$/i.test(word) && CLAUSE_VERB_BEFORE_RE.test(text.slice(0, start))) continue;
        const kind = lint.lint_kind();
        // Unknown names, jargon and style advice aren't safe substitutions.
        if (kind === "Spelling" && (TECH_SHORT_WORDS.has(word) || ignoredWords.has(word.toLowerCase()))) continue;
        if (kind === "Spelling" && /^[A-Za-z][A-Za-z0-9'’-]{1,48}$/.test(word)) spellingWords.add(word);
        if (kind === "Spelling" && /[A-Z0-9]/.test(word)) {
          if (isSentenceStart(text, start) && /^[A-Z][a-z]{4,}$/.test(word) &&
              suggestions.length >= 1 && suggestions[0].kind() === 0) {
            const firstText = suggestions[0].get_replacement_text();
            if (/^[A-Z][a-z]{4,}$/.test(firstText)) {
              spelling.push({start, word, first:firstText, sentenceStart:true});
            }
          }
          continue;
        }
        if (["Style", "Readability", "Redundancy", "Formatting"].includes(kind)) continue;
        const singleSpelling = kind === "Spelling" && /^[a-z]{5,}$/.test(word);
        const firstKind = suggestions.length ? suggestions[0].kind() : -1;
        const firstText = firstKind === 0 ? suggestions[0].get_replacement_text() : "";
        if (singleSpelling && suggestions.length > 1 && firstKind === 0) {
          spelling.push({start, word, first:firstText});
        } else if (kind === "Spelling" && /^[a-z]{4}$/.test(word) && !TECH_SHORT_WORDS.has(word) &&
            suggestions.length >= 1 && firstKind === 0 && /^[a-z]{4}$/.test(firstText) &&
            isAdjacentTransposition(word, firstText)) {
          spelling.push({start, word, first:firstText});
        }
        const whitelisted = rules.has(rule);
        const validSuggestion = suggestions.length === 1 && (
          firstKind === 0 || (whitelisted && firstKind === 1)
        );
        if ((!whitelisted && !singleSpelling) || !validSuggestion) {
          if (!singleSpelling && suggestions.length >= 1 && firstKind === 0 &&
              /^[A-Za-z0-9’' -]+$/.test(firstText)) {
            candidates.push({start, end, word, first:firstText});
          }
          if (kind === "Spelling") reasons.add(suggestions.length > 1 ? "spelling" : "unknownWord");
          else reasons.add(!whitelisted ? "rule" : "choices");
          continue;
        }
        const replacement = firstKind === 1 ? "" : firstText;
        const validReplacement = whitelisted
          ? replacement === "" || /^[A-Za-z0-9’' -]+$/.test(replacement)
          : /^[A-Za-z0-9’' -]+$/.test(replacement);
        if (!validReplacement) {
          reasons.add("unsafeEdit");
          continue;
        }
        edits.push({start, end, replacement});
      } finally {
        for (const suggestion of suggestions) suggestion.free();
        span.free();
        lint.free();
      }
    }
  }
  let boundary = text.length;
  // Both engines use UTF-16 positions. Shift unresolved words by edits
  // to their left so the second pass compares the same occurrences.
  for (const {start, end, replacement} of edits.sort((a,b) => b.start-a.start)) {
    if (end > boundary) { reasons.add("unsafeEdit"); continue; }
    const delta = replacement.length - (end - start);
    for (const candidate of spelling) {
      if (end <= candidate.start) candidate.start += delta;
    }
    for (const candidate of candidates) {
      if (end <= candidate.start) {
        candidate.start += delta;
        candidate.end += delta;
      }
    }
    corrected = corrected.slice(0,start) + replacement + corrected.slice(end);
    boundary = start;
  }
  // A dictionary can't reliably judge tense, clause relationships or long messages.
  const words = text.split(/\s+/).length;
  const contextual = /\b(am|is|are|was|were) (go|do|work|send|check|make|eat|come|want|need)\b|\b(?:yesterday|last week|last night|ago|although|unless)\b/iu.test(text);
  const longer = words > 14 || /[.!?]\s+\p{L}/u.test(text);
  const uncertain = reasons.size > 0;
  if (contextual) reasons.add("context");
  if (words > 120) reasons.add("long");
  else if (words > 14) reasons.add("length");
  if (/[.!?]\s+\p{L}/u.test(text)) reasons.add("sentences");
  const result = {text:corrected, needsAI:reasons.size > 0};
  if (result.needsAI) result.reasons = [...reasons];
  if (spelling.length) result.spelling = spelling;
  if (spellingWords.size) result.spellingWords = [...spellingWords];
  if (candidates.length) result.candidates = candidates;
  // A clean LanguageTool pass can clear length alone, or context when no tense mismatch exists.
  if (longer && words <= 120 && !uncertain && !contextual) result.lengthOnly = true;
  if (contextual && !uncertain && words <= 120) result.contextOnly = true;
  return result;
}

async function load() {
  const {LocalLinter} = await import("harper.js");
  // The inline bundle avoids file URL handling on Windows and inside app.asar.
  const {binaryInlined} = await import("harper.js/binaryInlined");
  return new LocalLinter({binary:binaryInlined});
}

const ready = load();
parentPort.on("message", async ({id, text, customWords}) => {
  try {
    const ignored = new Set(Array.isArray(customWords) ? customWords.map(w => String(w).toLowerCase()) : []);
    parentPort.postMessage({id, result:await analyze(await ready, text, ignored)});
  } catch {
    parentPort.postMessage({id, result:null});
  }
});
