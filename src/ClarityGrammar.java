import com.google.gson.Gson;
import org.languagetool.AnalyzedToken;
import org.languagetool.AnalyzedTokenReadings;
import org.languagetool.JLanguageTool;
import org.languagetool.Languages;
import org.languagetool.rules.RuleMatch;
import org.languagetool.synthesis.Synthesizer;
import java.io.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;

// One request at a time. Never include draft text in diagnostics.
class ClarityGrammar {
    private static final Map<String, String> PAIRS = Map.of(
        "these", "this", "those", "that", "this", "these", "that", "those");

    private static final Set<String> MONTHS = Set.of(
        "January", "February", "March", "April", "May", "June",
        "July", "August", "September", "October", "November", "December");

    private static final Set<String> AMBIGUOUS_MONTHS = Set.of(
        "May", "April", "June", "August");

    private static final Set<String> TIME_VERBS = Set.of(
        "is", "are", "was", "were", "be", "been",
        "start", "starts", "started", "begin", "begins", "began",
        "end", "ends", "ended", "meet", "meets", "met",
        "happen", "happens", "happened", "scheduled", "due", "born",
        "open", "opens", "opened", "close", "closes", "closed",
        "arrive", "arrives", "arrived", "leave", "leaves", "left",
        "launch", "launches", "launched");

    private static final Set<String> YEAR_GUARD_PREV = Set.of(
        "based", "working", "focus", "focused", "rely", "relying",
        "spent", "spend", "cap", "capped", "aim", "aimed",
        "look", "looking", "stare", "glance", "point", "set",
        "priced", "valued", "starting", "ending", "peaked", "around");

    private static final Set<String> TOPIC_NOUNS = Set.of(
        "report", "reports", "update", "updates", "note", "notes", "article",
        "book", "paper", "study", "data", "stats", "detail", "details", "info",
        "information", "summary", "review", "analysis", "presentation", "talk",
        "lecture", "video", "section", "chapter", "comment", "comments",
        "feedback", "focus", "depends", "depend", "depended", "rely", "relies",
        "relied", "count", "counts", "counted", "based", "call", "called",
        "click", "clicked", "work", "working", "worked");

    private static final Set<String> NON_TIME_AT_YEAR_PREV = Set.of(
        "starts", "begins", "ends", "closes", "closed", "opens", "opened",
        "stands", "stood", "sits", "sat", "runs", "ran", "sells", "sold",
        "trades", "traded", "listed", "quoted", "fixed", "locked", "held",
        "limit", "limited", "floor", "ceiling", "stops", "stopped", "lands",
        "landed", "hits", "hit", "reaches", "reached");

    private static final Set<String> FOR_YEAR_GUARD_PREV = Set.of(
        "waiting", "waited", "preparing", "prepared", "planning", "planned",
        "saving", "saved", "training", "trained", "hoping", "hoped", "aiming",
        "aimed", "looking", "looked", "budgeting", "ready", "readying",
        "registering", "applying", "scheduled", "slated", "targeted", "asking",
        "asked", "wishing", "praying", "packing", "studying", "working");

    private static final Set<String> PLANNING_NOUNS = Set.of(
        "plan", "plans", "budget", "goal", "goals", "target", "forecast",
        "roadmap", "release", "event", "conference", "trip", "tax", "taxes",
        "report", "invoice", "audit", "fiscal", "project", "campaign");

    private static final Set<String> PERFECT_PARTICIPLES = Set.of(
        "been", "lived", "worked", "known", "studied", "waited", "stayed",
        "played", "dated", "existed", "lasted", "remained", "kept", "held",
        "owned", "used", "taught", "run", "slept", "sat", "stood");

    private static final Set<String> DETERMINERS = Set.of(
        "the", "a", "an", "my", "our", "your", "his", "her", "their", "this", "that");

    private static final Set<String> BARE_DESTINATIONS = Set.of(
        "school", "work", "bed", "church", "college", "university",
        "class", "prison", "jail", "hospital", "market", "town", "sleep");

    private static final Set<String> DESTINATIONS = Set.of(
        "store", "shop", "office", "airport", "station", "hospital", "school",
        "gym", "park", "beach", "mall", "bank", "library", "cinema", "theater",
        "theatre", "restaurant", "cafe", "hotel", "house", "apartment", "clinic",
        "pharmacy", "market", "supermarket", "church", "bar", "club", "party",
        "meeting", "conference", "concert", "wedding", "doctor", "dentist",
        "city", "country", "island", "museum", "zoo", "farm", "factory",
        "warehouse", "building", "room", "kitchen", "bathroom", "bedroom",
        "garage", "basement", "attic", "roof", "garden", "yard", "pool",
        "lake", "river", "mountain", "mountains", "forest", "woods", "camp",
        "stadium", "arena", "court", "campus", "hall", "lobby", "desk",
        "counter", "window", "door", "gate", "bridge", "street", "road",
        "highway", "corner", "center", "centre", "downtown", "suburbs",
        "coast", "border");

    private static final Set<String> PHYSICAL_SPACES = Set.of(
        "room", "office", "building", "house", "store", "shop", "mall",
        "kitchen", "bathroom", "bedroom", "garage", "basement", "attic",
        "hall", "lobby", "car", "bus", "train", "plane", "elevator", "lift",
        "park", "garden", "yard", "gym", "clinic", "hospital", "school",
        "classroom", "church", "bank", "library", "restaurant", "cafe",
        "hotel", "apartment", "theater", "theatre", "cinema", "stadium",
        "warehouse", "factory", "museum", "city", "country", "station", "airport");

    private static final Set<String> ARRIVE_VENUES = Set.of(
        "airport", "station", "office", "hotel", "store", "shop", "school",
        "hospital", "house", "building", "restaurant", "cafe", "park", "beach",
        "party", "meeting", "conference", "venue", "gate", "door", "desk",
        "counter", "scene", "site", "location", "address", "destination",
        "spot", "stop", "port", "harbor", "terminal", "campus", "clinic",
        "bank", "library", "museum", "theater", "cinema", "stadium", "church",
        "wedding", "concert", "event", "top", "bottom", "end", "conclusion",
        "decision");

    private static final Set<String> ADVERB_DESTINATIONS = Set.of(
        "home", "downstairs", "upstairs", "abroad", "downtown", "indoors", "outdoors");

    private static final Set<String> SINGLE_PLACES = Set.of(
        "London", "Paris", "Tokyo", "Berlin", "Madrid", "Rome", "Sydney",
        "Melbourne", "Toronto", "Vancouver", "Montreal", "Chicago", "Boston",
        "Seattle", "Miami", "Austin", "Denver", "Atlanta", "Dallas", "Houston",
        "Singapore", "Dubai", "Seoul", "Beijing", "Shanghai", "Bangkok", "Manila",
        "Jakarta", "Mumbai", "Delhi", "Cebu", "England", "Britain", "France",
        "Germany", "Spain", "Italy", "Japan", "China", "India", "Canada",
        "Australia", "Brazil", "Mexico", "Korea", "Philippines", "Thailand",
        "Vietnam", "Indonesia", "Malaysia", "Europe", "Asia", "Africa", "America",
        "California", "Texas", "Florida");

    private static final Set<String> TWO_WORD_PLACES = Set.of(
        "New York", "Los Angeles", "San Francisco", "Hong Kong", "Las Vegas");

    private static final Set<String> PLACE_QUALIFIERS = Set.of(
        "Airport", "Station", "Hotel", "Hospital", "University", "School",
        "Street", "Road", "Avenue", "Lane", "Boulevard", "Drive", "Way",
        "Square", "Mall", "Plaza", "Hall", "Park", "Beach", "Tower",
        "Building", "Center", "Centre", "Bridge", "Port", "Harbor");

    private static final Set<String> OBJECT_PRONOUNS = Set.of(
        "me", "him", "her", "them", "us", "you");

    private static final Set<String> REPLY_OBJECTS = Set.of(
        "email", "emails", "message", "messages", "text", "letter", "comment",
        "post", "thread", "dm", "inquiry", "request", "question", "note",
        "ticket", "chat", "invitation");

    private static final Set<String> LISTEN_OBJECTS = Set.of(
        "music", "song", "songs", "podcast", "radio", "recording", "audio",
        "lecture", "speech", "story", "instructions", "advice", "teacher",
        "speaker", "boss", "client", "news", "playlist", "album", "track",
        "episode", "band", "voice", "feedback");

    private static final Set<String> WAIT_OBJECTS = Set.of(
        "bus", "train", "flight", "taxi", "uber", "cab", "car", "ride",
        "call", "email", "reply", "response", "answer", "result", "results",
        "update", "delivery", "package", "order", "food", "coffee", "friend",
        "friends", "boss", "client", "team", "manager", "doctor", "meeting",
        "signal", "confirmation", "approval", "feedback", "invoice", "payment",
        "link", "file", "files");

    private static final Set<String> GERUND_VERBS = Set.of(
        "help", "call", "check", "share", "review", "update", "support",
        "email", "contact", "fix", "test", "plan", "schedule", "watch",
        "play", "visit", "work", "talk", "go", "send", "make", "take",
        "come", "give", "leave", "buy", "pay", "ask", "tell", "use");

    private static final Set<String> ACTION_VERBS = Set.of(
        "work", "wait", "try", "study", "live", "play", "talk", "walk",
        "look", "use", "help", "call", "check", "write", "read", "send",
        "build", "learn", "run", "sleep", "eat", "drink", "drive", "travel",
        "stay", "sit", "stand", "think", "plan", "prepare", "search", "test",
        "debug", "fix", "code", "develop", "design", "manage", "lead", "teach",
        "train", "practice");

    private static final Set<String> INTRANSITIVE_PROGRESSIVE_VERBS = Set.of(
        "work", "wait", "try", "study", "live", "play", "talk", "walk",
        "sleep", "sit", "stand", "think", "travel", "stay", "listen", "look",
        "learn", "run", "go", "come", "code", "debug");

    private static final Set<String> PASSIVE_BASE_VERBS = Set.of(
        "fix", "update", "save", "send", "use", "check", "test", "build",
        "write", "design", "develop", "manage", "prepare", "plan", "call",
        "delete", "create", "remove", "deploy", "merge", "release", "ship",
        "publish", "close", "open", "finish", "complete", "approve", "cancel",
        "schedule", "assign", "review", "install", "configure", "replace",
        "resolve");

    private static final Set<String> COLLECTIVE_NOUNS = Set.of(
        "team", "family", "group", "crew", "gang", "crowd", "audience",
        "committee", "board", "class", "couple", "pair", "bunch", "set",
        "batch", "pack", "herd", "flock", "jury", "council", "party", "band",
        "cast", "squad", "club", "company", "department", "unit", "division",
        "rest", "lot", "majority", "minority", "staff", "public", "government",
        "army", "fleet", "league", "union", "guild", "clan", "tribe", "panel",
        "cabinet", "bench", "choir", "orchestra", "troupe", "faculty", "firm",
        "agency", "office", "community", "society", "generation", "population",
        "series", "species");

    private static final Set<String> INDEFINITE_BASE_VERBS = Set.of(
        "know", "care", "think", "want", "need", "like", "love", "say", "see",
        "make", "get", "go", "come", "work", "believe", "agree", "understand",
        "feel", "seem", "look", "try", "use", "help", "take", "give", "find",
        "tell", "ask", "call", "live", "keep", "leave", "start", "stop", "run",
        "eat", "sleep", "play", "read", "write", "speak", "listen", "wait",
        "pay", "buy", "sell", "send", "bring", "hold", "stand", "sit", "lose",
        "win", "hear", "mean", "remember", "forget", "expect", "hope", "wish");

    private static final Set<String> THEIR_ACTION_VBG = Set.of(
        "going", "coming", "leaving", "working", "waiting", "trying",
        "getting", "making", "taking", "looking", "running", "moving",
        "starting", "building", "buying", "calling", "checking", "driving",
        "eating", "helping", "learning", "living", "meeting", "paying",
        "planning", "playing", "reading", "sending", "staying", "studying",
        "talking", "thinking", "traveling", "travelling", "using", "visiting",
        "walking", "watching", "writing", "doing", "having", "being");

    private static final Set<String> PLURAL_QUANTIFIERS = Set.of(
        "many", "several", "few", "numerous", "multiple", "various", "both",
        "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten");

    private static final Set<String> INDEFINITE_PRONOUNS = Set.of(
        "everyone", "everybody", "someone", "somebody", "anyone", "anybody",
        "nobody", "everything", "something", "anything", "nothing");

    private static final Set<String> INDEFINITE_GUARD_PREV = Set.of(
        "do", "does", "did", "can", "could", "will", "would", "should",
        "must", "may", "might", "let", "help", "make", "made", "have",
        "had", "hear", "heard", "see", "saw", "watch", "watched");

    private static final Set<String> BE_FORMS = Set.of(
        "am", "is", "are", "was", "were", "be", "been", "being",
        "get", "gets", "got", "gotten", "getting");

    private static final Set<String> FOND_PREV = Set.of(
        "am", "is", "are", "was", "were", "be", "been", "'m", "'s", "'re",
        "very", "so", "quite", "really", "especially", "particularly",
        "too", "not", "still", "also", "always");

    private static final Map<String, String> IRREGULAR_PAST_TO_PARTICIPLE = Map.ofEntries(
        Map.entry("saw", "seen"), Map.entry("wrote", "written"), Map.entry("did", "done"),
        Map.entry("took", "taken"), Map.entry("went", "gone"), Map.entry("ate", "eaten"),
        Map.entry("broke", "broken"), Map.entry("chose", "chosen"), Map.entry("drove", "driven"),
        Map.entry("fell", "fallen"), Map.entry("flew", "flown"), Map.entry("forgot", "forgotten"),
        Map.entry("froze", "frozen"), Map.entry("gave", "given"), Map.entry("grew", "grown"),
        Map.entry("hid", "hidden"), Map.entry("knew", "known"), Map.entry("rode", "ridden"),
        Map.entry("rose", "risen"), Map.entry("shook", "shaken"), Map.entry("spoke", "spoken"),
        Map.entry("stole", "stolen"), Map.entry("swore", "sworn"), Map.entry("tore", "torn"),
        Map.entry("woke", "woken"), Map.entry("wore", "worn"), Map.entry("began", "begun"),
        Map.entry("drank", "drunk"), Map.entry("rang", "rung"), Map.entry("sang", "sung"),
        Map.entry("sank", "sunk"), Map.entry("swam", "swum"), Map.entry("came", "come"),
        Map.entry("ran", "run"));

    private static final Set<String> WAS_WERE_VERBS = Set.of(
        "go", "work", "wait", "try", "talk", "walk", "sleep", "eat", "come",
        "look", "listen", "drive", "study", "play", "stay", "sit",
        "stand", "think");

    private static final Set<String> WAS_WERE_NOUN_AMBIGUOUS = Set.of(
        "work", "sleep", "play", "talk", "walk", "drive", "study", "stay",
        "stand", "look", "wait", "try");

    private static final Set<String> THERE_PREP_PREV = Set.of(
        "in", "at", "on", "from", "to", "with", "for", "about", "by", "into",
        "under", "near", "behind", "inside", "outside");

    private static final Set<String> TIME_ADVERBS = Set.of(
        "today", "tomorrow", "yesterday", "now", "soon", "earlier", "later",
        "before", "after", "again", "already", "too", "yet");

    private static final Set<String> THEYRE_POSS_NOUNS = Set.of(
        "car", "house", "office", "team", "email", "project", "manager", "boss",
        "phone", "address", "laptop", "meeting", "file", "report", "plan", "idea",
        "job", "work", "order", "account", "schedule", "reply", "response");

    private static final Set<String> YOURE_PREDICATES = Set.of(
        "welcome", "right", "wrong", "ready", "late", "early", "busy", "free",
        "sure", "done", "here", "there", "awesome", "great", "amazing", "kind",
        "sweet", "funny", "crazy", "kidding", "joking");

    private static final Set<String> YOURE_POSS_NOUNS = Set.of(
        "email", "message", "file", "report", "code", "car", "house", "office",
        "team", "boss", "manager", "phone", "address", "name", "turn", "fault",
        "idea", "plan", "work", "job", "laptop", "account", "password", "order",
        "invoice", "payment", "schedule", "meeting", "reply", "response",
        "question", "comment", "feedback", "update", "help");

    private static final Set<String> YOURE_PREV_WORDS = Set.of(
        "for", "to", "in", "on", "at", "with", "from", "about", "of",
        "received", "got", "read", "saw", "checked", "liked", "loved",
        "appreciate", "need", "want", "found", "missed");

    private static final Set<String> ITS_CONTRACTION_STRICT_NEXT = Set.of(
        "been", "going", "getting", "done", "okay", "ok", "not", "almost",
        "already", "really", "so", "too");

    private static final Set<String> ITS_CONTRACTION_NOUN_GUARD_NEXT = Set.of(
        "working", "fine", "ready", "still", "just", "very");

    private static final Set<String> ITS_CONTRACTION_ATTITUDE_PREV = Set.of(
        "think", "thought", "know", "knew", "guess", "believe", "hope", "sure",
        "mean", "means", "said", "say", "says", "told", "looks", "seems",
        "feels", "heard", "maybe", "perhaps", "well", "yes", "no", "yeah",
        "actually", "honestly", "basically", "probably", "hopefully",
        "unfortunately", "luckily");

    private static final Set<String> ITS_CONTRACTION_ADJ = Set.of(
        "good", "great", "nice", "hard", "easy", "important", "possible",
        "impossible", "clear", "true");

    private static final Set<String> ITS_ATTR_PREV = Set.of(
        "in", "on", "at", "to", "for", "with", "from", "about", "of",
        "change", "changed", "check", "checked", "update", "updated", "fix",
        "fixed", "keep", "kept", "lose", "lost", "wagged", "showed");

    private static final Set<String> ITS_ATTR_NOUNS = Set.of(
        "color", "size", "name", "shape", "value", "price", "status", "state",
        "type", "length", "width", "height", "weight", "speed", "tail", "cover",
        "title", "content", "contents", "purpose", "goal", "role", "effect",
        "impact", "own", "way", "place", "position", "limit", "limits", "scope",
        "design", "layout", "format", "version", "origin", "source", "root",
        "edge", "edges", "surface", "center", "centre", "base", "top", "bottom",
        "side", "sides", "end", "ends");

    private static final Set<String> COMPARATIVE_WORDS = Set.of(
        "more", "less", "better", "worse", "faster", "slower", "bigger", "smaller",
        "higher", "lower", "longer", "shorter", "older", "younger", "earlier",
        "later", "cheaper", "easier", "harder", "stronger", "weaker", "closer",
        "farther", "further", "greater", "fewer", "rather", "other");

    private static final Set<String> TOO_ADJ = Set.of(
        "late", "early", "busy", "tired", "big", "small", "long", "short",
        "high", "low", "hot", "cold", "loud", "quiet", "hard", "easy", "heavy",
        "expensive", "cheap", "far", "soon", "old", "young", "dark", "bright",
        "noisy", "crowded", "risky", "complex", "complicated", "difficult",
        "simple", "bad", "good");

    private static final Set<String> TOO_PREV = Set.of(
        "am", "is", "are", "was", "were", "be", "been", "'m", "'s", "'re",
        "way", "far", "much", "little", "feel", "feels", "felt", "seems",
        "seemed", "looks", "looked", "sounds", "sounded", "got", "getting",
        "become", "became", "stay", "stayed", "arrived", "came", "went",
        "ate", "drank", "spent", "cost", "costs", "takes", "took", "have",
        "has", "had");

    private static final Set<String> TOO_MUCH_PREV = Set.of(
        "am", "is", "are", "was", "were", "be", "been", "'m", "'s", "'re",
        "way", "far", "much", "little", "feel", "feels", "felt", "seems",
        "seemed", "looks", "looked", "sounds", "sounded", "got", "getting",
        "become", "became", "stay", "stayed", "arrived", "came", "went",
        "ate", "drank", "spent", "cost", "costs", "takes", "took", "have",
        "has", "had", "not", "never", "always", "just", "still", "also",
        "really", "almost", "probably", "need", "needs", "needed", "want",
        "wants", "wanted", "pay", "pays", "paid", "use", "uses", "work",
        "works", "worked", "talk", "talks", "talked", "worry", "worries",
        "think", "thinks", "care", "cares", "sleep", "sleeps", "charge",
        "charges", "ask", "asks", "expect", "expects", "require", "requires",
        "make", "makes", "made", "give", "gives", "gave", "put", "puts",
        "get", "gets", "hold", "holds", "held", "carry", "carries", "drink",
        "drinks", "eat", "eats", "spend", "spends");

    private static final Set<String> CLAUSE_STARTERS = Set.of(
        "and", "but", "so", "because", "if", "when", "that", "since", ",");

    private static boolean chunk(AnalyzedTokenReadings token, String tag) {
        return token.getChunkTags().stream().anyMatch(t -> tag.equals(t.toString()));
    }

    private static String lower(AnalyzedTokenReadings t) {
        return t.getToken().toLowerCase(Locale.ROOT);
    }

    private static String matchCase(String original, String replacement) {
        if (original.isEmpty() || replacement.isEmpty()) return replacement;
        if (Character.isUpperCase(original.charAt(0))) {
            return Character.toUpperCase(replacement.charAt(0)) + replacement.substring(1);
        }
        return replacement;
    }

    private static boolean overlaps(int start, int end, List<int[]> spans) {
        for (int[] s : spans) {
            if (start < s[1] && end > s[0]) return true;
        }
        return false;
    }

    private static void addEdit(List<Object> edits, List<int[]> occupied, String text,
                                String rule, int start, int end, String replacement) {
        if (start < 0 || start >= end || end > text.length() || replacement == null || replacement.isEmpty()) return;
        if (overlaps(start, end, occupied)) return;
        String orig = text.substring(start, end);
        String cased = matchCase(orig, replacement);
        if (cased.equals(orig)) return;
        edits.add(Map.of("rule", rule, "category", "GRAMMAR",
            "start", start, "end", end, "options", List.of(cased)));
        occupied.add(new int[]{start, end});
    }

    private static void addUncertain(List<Object> edits, List<int[]> occupied, String text,
                                     int start, int end) {
        if (start < 0 || start >= end || end > text.length()) return;
        if (overlaps(start, end, occupied)) return;
        edits.add(Map.of("rule", "UNCERTAIN_GRAMMAR", "category", "GRAMMAR",
            "start", start, "end", end, "options", List.of()));
        occupied.add(new int[]{start, end});
    }

    private static String synthesize(Synthesizer synth, AnalyzedTokenReadings token,
                                     String sourcePrefix, String targetTag, boolean allowFallback) {
        if (synth == null) return null;
        try {
            for (var reading : token.getReadings()) {
                String pos = reading.getPOSTag();
                if (pos != null && pos.startsWith(sourcePrefix)) {
                    String[] forms = synth.synthesize(reading, targetTag);
                    if (forms != null) {
                        for (String form : forms) {
                            if (form != null && form.matches("[A-Za-z]+")) {
                                return form.toLowerCase(Locale.ROOT);
                            }
                        }
                    }
                }
            }
            if (allowFallback) {
                String word = token.getToken().toLowerCase(Locale.ROOT);
                String[] forms = synth.synthesize(new AnalyzedToken(word, sourcePrefix, word), targetTag);
                if (forms != null) {
                    for (String form : forms) {
                        if (form != null && form.matches("[A-Za-z]+")) {
                            return form.toLowerCase(Locale.ROOT);
                        }
                    }
                }
            }
        } catch (IOException ignored) {}
        return null;
    }

    // Return the token count (starting at idx) if a known place name starts here, else 0.
    private static int placeLength(AnalyzedTokenReadings[] tokens, int idx) {
        if (idx >= tokens.length) return 0;
        String w1 = tokens[idx].getToken();
        if (idx + 1 < tokens.length) {
            String two = w1 + " " + tokens[idx + 1].getToken();
            if (TWO_WORD_PLACES.contains(two)) {
                if (idx + 2 < tokens.length && PLACE_QUALIFIERS.contains(tokens[idx + 2].getToken())) return 0;
                return 2;
            }
        }
        if (SINGLE_PLACES.contains(w1)) {
            if (idx + 1 < tokens.length && PLACE_QUALIFIERS.contains(tokens[idx + 1].getToken())) return 0;
            return 1;
        }
        return 0;
    }

    private static boolean isDayNumber(String s) {
        return s.matches("([1-9]|[12]\\d|3[01])(st|nd|rd|th)?");
    }

    private static boolean isClockTime(AnalyzedTokenReadings[] tokens, int idx) {
        if (idx >= tokens.length) return false;
        String t = tokens[idx].getToken();
        // e.g. "5pm", "11am", "7:30pm"
        if (t.matches("(?i)(?:[1-9]|1[0-2])(?::[0-5]\\d)?(?:am|pm)")) return true;
        // e.g. "5 o'clock"
        if (t.matches("(?:[1-9]|1[0-2])") && idx + 1 < tokens.length &&
            lower(tokens[idx + 1]).equals("o'clock")) return true;
        // e.g. "7:00" tokenized as "7", ":", "00"
        if (t.matches("(?:0?\\d|1\\d|2[0-3])") && idx + 2 < tokens.length &&
            tokens[idx + 1].getToken().equals(":") &&
            tokens[idx + 2].getToken().matches("[0-5]\\d")) {
            return true;
        }
        // e.g. "5 am" or "5 a.m."
        if (t.matches("(?:[1-9]|1[0-2])") && idx + 1 < tokens.length) {
            String n = lower(tokens[idx + 1]);
            if (n.equals("am") || n.equals("pm")) return true;
            if ((n.equals("a") || n.equals("p")) && idx + 4 < tokens.length &&
                tokens[idx + 1 + 1].getToken().equals(".") &&
                lower(tokens[idx + 1 + 2]).equals("m") &&
                tokens[idx + 1 + 3].getToken().equals(".")) return true;
        }
        // e.g. standalone "noon" or "midnight"
        String tl = t.toLowerCase(Locale.ROOT);
        if (tl.equals("noon") || tl.equals("midnight")) {
            if (idx + 1 < tokens.length) {
                var next = tokens[idx + 1];
                if (next.hasPosTagStartingWith("NN") || next.hasPosTag("JJ")) return false;
            }
            return true;
        }
        return false;
    }

    // Resolve the noun phrase before applying verb edits: changing the number
    // of a subject can invalidate a verb suggestion from the same pass.
    private static List<Object> agreement(JLanguageTool checker, String text, List<RuleMatch> rules)
            throws IOException {
        var edits = new ArrayList<>();
        if (!text.matches("(?is).*\\b(these|those|this|that)\\s+.*")) return edits;
        int base = 0;
        for (var sentence : checker.analyzeText(text)) {
            var tokens = sentence.getTokensWithoutWhitespace();
            for (int i = 1; i < tokens.length - 1; i++) {
                var det = tokens[i];
                String word = det.getToken();
                String key = word.toLowerCase(Locale.ROOT);
                if (!PAIRS.containsKey(key) || !det.hasPosTag("DT")) continue;
                boolean plural = key.equals("these") || key.equals("those");
                String number = plural ? "singular" : "plural";
                if (!chunk(det, "B-NP-" + number) || chunk(det, "E-NP-" + number)) continue;
                int j = i + 1;
                while (j < tokens.length && chunk(tokens[j], "I-NP-" + number)) j++;
                if (j == tokens.length || !chunk(tokens[j], "E-NP-" + number)) continue;
                var noun = tokens[j];
                if (!noun.hasPosTagStartingWith("NN") || noun.hasPosTagStartingWith("NNP")) continue;
                if (noun.hasPosTag("NNS") && (noun.hasPosTag("NN") || noun.hasPosTag("NN:UN"))) continue;
                int start = base + det.getStartPos();
                int end = base + noun.getEndPos();
                if (end > text.length() || !text.startsWith(word, start)) continue;
                String phrase = text.substring(start, end);
                if (!phrase.matches("[A-Za-z]+(?: +[A-Za-z]+)+")) continue;
                var flag = rules.stream().filter(m -> m.getFromPos() == start &&
                    m.getRule().getId().matches("THIS_NNS|THIS_TOOLS|THIS_TWO_MEN")).findFirst();
                String next = j + 1 < tokens.length ? lower(tokens[j + 1]) : "";
                boolean pluralVerb = next.matches("are|were|have|do");
                boolean singularVerb = next.matches("is|was|has|does");
                String previous = lower(tokens[i - 1]);
                if (noun.hasPosTagStartingWith("VB") && previous.matches(
                        "if|whether|when|why|how|while|because|unless|that|do|did|can|will|would|should|could")) continue;
                if (flag.isEmpty()) {
                    // Guard pronoun + verb, complement clauses and time expressions.
                    if (key.equals("that") || tokens[i + 1].getToken().matches("(?i)last|next|every")) continue;
                    boolean object = chunk(tokens[i - 1], "B-PRT") ||
                        (chunk(tokens[i - 1], "B-PP") && previous.matches("with|about|from|into|for|to|of|at|on|in")) ||
                        (next.matches("and|or") && j + 2 < tokens.length &&
                         PAIRS.containsKey(lower(tokens[j + 2])));
                    if (!singularVerb && !pluralVerb && !object &&
                        (noun.hasPosTagStartingWith("VB") || !noun.hasPosTag("NN"))) continue;
                }
                String replacement = PAIRS.get(key);
                if (Character.isUpperCase(word.charAt(0)))
                    replacement = Character.toUpperCase(replacement.charAt(0)) + replacement.substring(1);
                int changeEnd = start + word.length();
                if ((plural && pluralVerb) || (!plural && singularVerb)) {
                    // When the verb agrees with the determiner, keep both and
                    // use the engine's noun inflection, if it supplied one.
                    if (flag.isEmpty() || flag.get().getToPos() != end) continue;
                    var alternative = flag.get().getSuggestedReplacements().stream()
                        .filter(s -> s.startsWith(word + " ") && !s.equals(phrase)).findFirst();
                    if (alternative.isEmpty()) continue;
                    replacement = alternative.get();
                    changeEnd = end;
                }
                edits.add(Map.of("rule", "DEMONSTRATIVE_AGREEMENT", "category", "GRAMMAR",
                    "start", start, "end", changeEnd, "options", List.of(replacement)));
            }
            base += sentence.getText().length();
        }
        return edits;
    }

    private static List<Object> extraGrammar(Synthesizer synth,
                                             List<org.languagetool.AnalyzedSentence> sentences,
                                             String text, List<int[]> occupied) throws IOException {
        var edits = new ArrayList<>();
        int base = 0;
        for (var sentence : sentences) {
            var tokens = sentence.getTokensWithoutWhitespace();
            boolean hasPerfectDuration = false;
            boolean hasPlanningNoun = false;
            for (int k = 1; k < tokens.length; k++) {
                String kl = lower(tokens[k]);
                if (PLANNING_NOUNS.contains(kl)) hasPlanningNoun = true;
                if (kl.matches("have|has|had|'ve|'s|'d") && k + 1 < tokens.length) {
                    var next = tokens[k + 1];
                    String nl = lower(next);
                    if (PERFECT_PARTICIPLES.contains(nl) ||
                        (nl.equals("been") && k + 2 < tokens.length && tokens[k + 2].hasPosTag("VBG"))) {
                        hasPerfectDuration = true;
                    }
                }
            }

            for (int i = 1; i < tokens.length; i++) {
                var tok = tokens[i];
                String w = lower(tok);
                String prev = i > 1 ? lower(tokens[i - 1]) : "";
                String prev2 = i > 2 ? lower(tokens[i - 2]) : "";
                String prev3 = i > 3 ? lower(tokens[i - 3]) : "";
                String next = i + 1 < tokens.length ? lower(tokens[i + 1]) : "";
                String next2 = i + 2 < tokens.length ? lower(tokens[i + 2]) : "";
                int start = base + tok.getStartPos();
                int end = base + tok.getEndPos();

                // 1. PREPOSITION_TIME
                if ((w.equals("on") || w.equals("at")) && i + 1 < tokens.length) {
                    String nTok = tokens[i + 1].getToken();
                    boolean topicOn = w.equals("on") && TOPIC_NOUNS.contains(prev);
                    boolean nonTimeAtYear = w.equals("at") && NON_TIME_AT_YEAR_PREV.contains(prev);
                    boolean next2PunctOrSuffix = i + 2 < tokens.length &&
                        tokens[i + 2].getToken().matches("'.*|-|/");
                    if (nTok.matches("(?:19|20)\\d{2}") && !YEAR_GUARD_PREV.contains(prev) &&
                        !topicOn && !nonTimeAtYear && !next2PunctOrSuffix &&
                        !(i + 2 < tokens.length && tokens[i + 2].hasPosTagStartingWith("NN"))) {
                        addEdit(edits, occupied, text, "PREPOSITION_TIME", start, end, "in");
                        continue;
                    }
                    if (MONTHS.contains(nTok) && !topicOn && !next2PunctOrSuffix &&
                        !isDayNumber(tokens.length > i + 2 ? tokens[i + 2].getToken() : "") &&
                        !next2.equals("of") && !next2.equals("the") &&
                        !(i + 2 < tokens.length && tokens[i + 2].getToken().matches("[A-Z][a-z]+"))) {
                        boolean okMonth = true;
                        if (AMBIGUOUS_MONTHS.contains(nTok) && !TIME_VERBS.contains(prev)) {
                            okMonth = false;
                        }
                        if (okMonth) {
                            addEdit(edits, occupied, text, "PREPOSITION_TIME", start, end, "in");
                            continue;
                        }
                    }
                }
                if ((w.equals("in") || w.equals("at")) && i + 2 < tokens.length &&
                    MONTHS.contains(tokens[i + 1].getToken()) && isDayNumber(tokens[i + 2].getToken())) {
                    addEdit(edits, occupied, text, "PREPOSITION_TIME", start, end, "on");
                    continue;
                }
                if ((w.equals("in") || w.equals("on")) && i + 1 < tokens.length) {
                    if (isClockTime(tokens, i + 1)) {
                        addEdit(edits, occupied, text, "PREPOSITION_TIME", start, end, "at");
                        continue;
                    }
                    if (next.equals("night")) {
                        boolean modified = i + 2 < tokens.length &&
                            (tokens[i + 2].hasPosTagStartingWith("NN") ||
                             tokens[i + 2].hasPosTag("JJ") ||
                             tokens[i + 2].hasPosTag("CD"));
                        if (!modified) {
                            addEdit(edits, occupied, text, "PREPOSITION_TIME", start, end, "at");
                            continue;
                        }
                    }
                    if (w.equals("in") && next.equals("the") && next2.equals("weekend")) {
                        addEdit(edits, occupied, text, "PREPOSITION_TIME", start, end, "on");
                        continue;
                    }
                }
                if (w.equals("for") && hasPerfectDuration && !hasPlanningNoun &&
                    !FOR_YEAR_GUARD_PREV.contains(prev) &&
                    i + 1 < tokens.length && tokens[i + 1].getToken().matches("(?:19|20)\\d{2}")) {
                    addEdit(edits, occupied, text, "PREPOSITION_TIME", start, end, "since");
                    continue;
                }

                // 2. PREPOSITION_PLACE
                if (w.matches("go|goes|going|went|gone") && next.equals("at") && i + 2 < tokens.length) {
                    int atStart = base + tokens[i + 1].getStartPos();
                    int atEnd = base + tokens[i + 1].getEndPos();
                    if (BARE_DESTINATIONS.contains(next2) ||
                        (DETERMINERS.contains(next2) && i + 3 < tokens.length &&
                         DESTINATIONS.contains(lower(tokens[i + 3])))) {
                        addEdit(edits, occupied, text, "PREPOSITION_PLACE", atStart, atEnd, "to");
                        continue;
                    }
                }
                if (w.matches("go|goes|going|went|gone|come|came|coming|get|got|getting|arrive|arrives|arrived|arriving|return|returned|returning|head|headed|heading|drive|drove|driving|walk|walked|walking|run|ran|running") &&
                    next.equals("to") && i + 2 < tokens.length && ADVERB_DESTINATIONS.contains(next2)) {
                    boolean nounAfter = i + 3 < tokens.length && tokens[i + 3].hasPosTagStartingWith("NN");
                    if (!nounAfter) {
                        addEdit(edits, occupied, text, "PREPOSITION_PLACE",
                            start, base + tokens[i + 2].getEndPos(),
                            tokens[i].getToken() + " " + tokens[i + 2].getToken());
                        continue;
                    }
                }
                if (w.matches("arrive|arrives|arrived|arriving") && next.equals("to") && i + 2 < tokens.length) {
                    int toStart = base + tokens[i + 1].getStartPos();
                    int toEnd = base + tokens[i + 1].getEndPos();
                    if (next2.matches("work|school|class|church") ||
                        (DETERMINERS.contains(next2) && i + 3 < tokens.length &&
                         ARRIVE_VENUES.contains(lower(tokens[i + 3])))) {
                        addEdit(edits, occupied, text, "PREPOSITION_PLACE", toStart, toEnd, "at");
                        continue;
                    }
                    if (placeLength(tokens, i + 2) > 0) {
                        addEdit(edits, occupied, text, "PREPOSITION_PLACE", toStart, toEnd, "in");
                        continue;
                    }
                }
                if (w.equals("in") && next.equals("home")) {
                    boolean nounAfter = i + 2 < tokens.length &&
                        (tokens[i + 2].hasPosTagStartingWith("NN") ||
                         tokens[i + 2].hasPosTag("VBG") ||
                         tokens[i + 2].hasPosTag("JJ") ||
                         tokens[i + 2].getToken().matches("-|'.*"));
                    if (!nounAfter) {
                        addEdit(edits, occupied, text, "PREPOSITION_PLACE", start, end, "at");
                        continue;
                    }
                }
                if (w.matches("enter|enters|entered|entering") && next.equals("into") &&
                    i + 3 < tokens.length && DETERMINERS.contains(next2) &&
                    PHYSICAL_SPACES.contains(lower(tokens[i + 3]))) {
                    addEdit(edits, occupied, text, "PREPOSITION_PLACE",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (w.matches("reach|reaches|reached|reaching") && !BE_FORMS.contains(prev) &&
                    next.equals("at") && i + 2 < tokens.length &&
                    (next2.equals("home") || (DETERMINERS.contains(next2) && i + 3 < tokens.length &&
                     (DESTINATIONS.contains(lower(tokens[i + 3])) || ARRIVE_VENUES.contains(lower(tokens[i + 3])))))) {
                    addEdit(edits, occupied, text, "PREPOSITION_PLACE",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (w.matches("get|got|getting") && next.equals("off") && next2.equals("from")) {
                    addEdit(edits, occupied, text, "PREPOSITION_PLACE",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 2].getEndPos(),
                        tokens[i + 1].getToken());
                    continue;
                }
                if (w.matches("live|lives|lived|living") && next.equals("on")) {
                    int pLen = placeLength(tokens, i + 2);
                    boolean broadcast = prev.matches("go|goes|going|went|gone|is|are|was|were|be|been|being|stream|streams|streaming|streamed|broadcast|broadcasts|broadcasting|air|airs|airing|aired");
                    boolean channelAfter = pLen > 0 && i + 2 + pLen < tokens.length &&
                        tokens[i + 2 + pLen].getToken().matches("\\d+|TV|News|Radio|Today|Channel");
                    if (pLen > 0 && !broadcast && !channelAfter) {
                        addEdit(edits, occupied, text, "PREPOSITION_PLACE",
                            base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "in");
                        continue;
                    }
                }

                // 3. PREPOSITION_COLLOCATION
                if (w.matches("reply|replied|replying") && i + 1 < tokens.length &&
                    !(w.equals("reply") && prev.matches("the|a|an|my|your|his|her|our|their|this|that|quick|fast|late|kind|prompt|short|first|last|no|any|for|of|in|on|at|with|from|about|by")) &&
                    !(next.equals("you") && i + 2 < tokens.length &&
                      (tokens[i + 2].hasPosTag("VBD") || tokens[i + 2].hasPosTag("VBP") ||
                       tokens[i + 2].hasPosTag("VBZ") || tokens[i + 2].hasPosTag("MD"))) &&
                    (OBJECT_PRONOUNS.contains(next) ||
                     (DETERMINERS.contains(next) && i + 2 < tokens.length && REPLY_OBJECTS.contains(next2)))) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 1].getEndPos(),
                        tokens[i].getToken() + " to " + tokens[i + 1].getToken());
                    continue;
                }
                if (w.matches("listen|listens|listened|listening") && i + 1 < tokens.length &&
                    !(w.equals("listen") && prev.matches("a|an|the|this|that|my|your|one|quick|good|close")) &&
                    (OBJECT_PRONOUNS.contains(next) ||
                     LISTEN_OBJECTS.contains(next) ||
                     (DETERMINERS.contains(next) && i + 2 < tokens.length && LISTEN_OBJECTS.contains(next2)))) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 1].getEndPos(),
                        tokens[i].getToken() + " to " + tokens[i + 1].getToken());
                    continue;
                }
                if (w.matches("wait|waits|waited|waiting") && i + 1 < tokens.length &&
                    !(w.equals("wait") && prev.matches("the|a|an|my|your|his|her|our|their|this|that|long|short|brief|quick|no|any|for|of|in|on|at|with|from|about|by")) &&
                    !(w.equals("wait") && next.equals("you") &&
                      (i == 1 || (i + 2 < tokens.length &&
                       (tokens[i + 2].hasPosTag("VBD") || tokens[i + 2].hasPosTag("VBP") ||
                        tokens[i + 2].hasPosTag("VBZ") || tokens[i + 2].hasPosTag("MD") ||
                        tokens[i + 2].hasPosTag("RB") ||
                        next2.matches("already|didn't|don't|can't|won't|haven't|aren't|weren't|just|never|really|actually|even"))))) &&
                    (OBJECT_PRONOUNS.contains(next) ||
                     (DETERMINERS.contains(next) && i + 2 < tokens.length && WAIT_OBJECTS.contains(next2)))) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 1].getEndPos(),
                        tokens[i].getToken() + " for " + tokens[i + 1].getToken());
                    continue;
                }
                if (w.matches("explain|explains|explained|explaining") && next.equals("about") &&
                    next2.matches("the|a|an|this|that|these|those|my|your|his|her|our|their|how|why|what|it|everything")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (w.matches("describe|describes|described|describing") && next.equals("about") && i + 2 < tokens.length) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (w.matches("emphasize|emphasizes|emphasized|emphasizing") && next.equals("on") && i + 2 < tokens.length) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if ((w.equals("requesting") ||
                     (w.equals("requested") && !BE_FORMS.contains(prev) &&
                      (prev.matches("i|we|they|you|he|she|it|who|have|has|had|'ve|'d|also|just|already|even") ||
                       (i > 1 && tokens[i - 1].hasPosTagStartingWith("NNP")))) ||
                     (w.matches("request|requests") &&
                      ((i == 1 && w.equals("request")) ||
                       prev.matches("to|will|would|can|could|should|must|please|did|didn't|don't|doesn't|i|we|they|you|he|she|it|who|that|also|just|usually|often|always")))) &&
                    next.equals("for") && i + 2 < tokens.length) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (((w.equals("contacted") && !BE_FORMS.contains(prev) && !BE_FORMS.contains(prev2)) ||
                     w.equals("contacting") ||
                     (w.equals("contact") && prev.matches("to|will|would|can|could|should|must|please|did|didn't|don't|i|we|they|you"))) &&
                    next.equals("with") && i + 2 < tokens.length) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (w.matches("marry|marries|married|marrying") && next.equals("with") &&
                    i + 2 < tokens.length && !BE_FORMS.contains(prev) &&
                    !prev.matches("stay|stayed|remain|remained") &&
                    !next2.matches("children|kids|two|three|four|five|no")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (w.matches("cope|copes|coped|coping") && next.equals("up") && next2.equals("with")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        start, base + tokens[i + 2].getEndPos(),
                        tokens[i].getToken() + " " + tokens[i + 2].getToken());
                    continue;
                }
                if (w.equals("proud") && next.equals("for") &&
                    !next2.matches("years|months|weeks|days|hours|decades|a|long|so|many|now|once|ages|centuries")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "of");
                    continue;
                }
                if (w.equals("scared") && next.equals("from") &&
                    !(next2.equals("the") && i + 3 < tokens.length &&
                      lower(tokens[i + 3]).matches("start|beginning|moment|day|time|very")) &&
                    !next2.equals("head")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "of");
                    continue;
                }
                if (w.matches("consist|consists|consisted|consisting") && next.equals("from")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "of");
                    continue;
                }
                if (w.equals("similar") && next.equals("with")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "to");
                    continue;
                }
                if (w.equals("allergic") && next.matches("for|of|from") &&
                    !(next.equals("for") && next2.matches("years|months|weeks|days|hours|decades|a|long|so|many|now|once|ages|centuries"))) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "to");
                    continue;
                }
                if (w.equals("angry") && next.equals("on") &&
                    (OBJECT_PRONOUNS.contains(next2) ||
                     next2.matches("everyone|everybody|someone|somebody|anyone|anybody|nobody|people") ||
                     (DETERMINERS.contains(next2) && i + 3 < tokens.length &&
                      lower(tokens[i + 3]).matches("boss|manager|team|friend|friends|brother|sister|mom|dad|mother|father|wife|husband|partner|child|children|kid|kids|son|daughter|teacher|client|customer|coworker|colleague|neighbor|driver|guy|man|woman|person|girl|boy|staff")))) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "at");
                    continue;
                }
                if (w.matches("agree|agrees|agreed|agreeing") && next.equals("to") &&
                    OBJECT_PRONOUNS.contains(next2)) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "with");
                    continue;
                }
                if (w.matches("apologize|apologizes|apologized|apologizing") && next.equals("about")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "for");
                    continue;
                }
                if (w.matches("depend|depends|depended|depending") && next.equals("from")) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "on");
                    continue;
                }
                if (w.equals("fond") && next.equals("on") && FOND_PREV.contains(prev)) {
                    addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), "of");
                    continue;
                }
                if (w.matches("prefer|prefers|preferred") && !next.equals("to")) {
                    for (int j = i + 1; j < Math.min(tokens.length - 1, i + 5); j++) {
                        if (lower(tokens[j]).equals("than") &&
                            !lower(tokens[j - 1]).matches("rather|other|more|less|fewer") &&
                            !tokens[j - 1].hasPosTag("JJR") &&
                            !tokens[j - 1].hasPosTag("RBR")) {
                            addEdit(edits, occupied, text, "PREPOSITION_COLLOCATION",
                                base + tokens[j].getStartPos(), base + tokens[j].getEndPos(), "to");
                            break;
                        }
                    }
                }

                // 4. PREPOSITION_GERUND
                if (w.matches("before|after|without") && next.equals("to") && i + 2 < tokens.length &&
                    tokens[i + 2].hasPosTag("VB") &&
                    !(w.matches("before|after") && prev.matches("right|just|shortly|soon|long|never|ever|day|days|week|weeks|month|months|year|years|minutes|hours|seconds|immediately|directly|straight"))) {
                    String ing = synthesize(synth, tokens[i + 2], "VB", "VBG", false);
                    if (ing != null) {
                        addEdit(edits, occupied, text, "PREPOSITION_GERUND",
                            start, base + tokens[i + 2].getEndPos(),
                            tokens[i].getToken() + " " + ing);
                        continue;
                    }
                }
                if (((w.equals("instead") && next.equals("of")) ||
                     (w.equals("thanks") && next.equals("for")) ||
                     (prev.equals("thank") && w.equals("you") && next.equals("for"))) &&
                    i + 2 < tokens.length) {
                    var verbTok = tokens[i + 2];
                    String vl = lower(verbTok);
                    boolean pureVerb = verbTok.hasPosTag("VB") &&
                        !verbTok.hasPosTagStartingWith("NN") &&
                        !verbTok.hasPosTag("JJ") && !verbTok.hasPosTag("DT") && !verbTok.hasPosTag("PRP");
                    boolean objFollow = i + 3 < tokens.length &&
                        (OBJECT_PRONOUNS.contains(lower(tokens[i + 3])) ||
                         DETERMINERS.contains(lower(tokens[i + 3])) ||
                         lower(tokens[i + 3]).matches("there|here|home|out|back|away|it"));
                    if (pureVerb || (GERUND_VERBS.contains(vl) && objFollow)) {
                        String ing = synthesize(synth, verbTok, "VB", "VBG", true);
                        if (ing != null) {
                            addEdit(edits, occupied, text, "PREPOSITION_GERUND",
                                base + verbTok.getStartPos(), base + verbTok.getEndPos(), ing);
                            continue;
                        }
                    }
                }
                if (w.equals("without") && i + 1 < tokens.length) {
                    var verbTok = tokens[i + 1];
                    String vl = lower(verbTok);
                    boolean pureVerb = verbTok.hasPosTag("VB") &&
                        !verbTok.hasPosTagStartingWith("NN") &&
                        !verbTok.hasPosTag("JJ") && !verbTok.hasPosTag("DT") && !verbTok.hasPosTag("PRP");
                    boolean objFollow = i + 2 < tokens.length &&
                        (OBJECT_PRONOUNS.contains(lower(tokens[i + 2])) ||
                         DETERMINERS.contains(lower(tokens[i + 2])) ||
                         lower(tokens[i + 2]).matches("there|here|home|out|back|away|it"));
                    if (pureVerb || (GERUND_VERBS.contains(vl) && objFollow)) {
                        String ing = synthesize(synth, verbTok, "VB", "VBG", true);
                        if (ing != null) {
                            addEdit(edits, occupied, text, "PREPOSITION_GERUND",
                                base + verbTok.getStartPos(), base + verbTok.getEndPos(), ing);
                            continue;
                        }
                    }
                }
                if (w.equals("tired") && prev.matches("am|is|are|was|were|'m|'s|'re") &&
                    next.equals("to") && i + 2 < tokens.length && tokens[i + 2].hasPosTag("VB")) {
                    String ing = synthesize(synth, tokens[i + 2], "VB", "VBG", false);
                    if (ing != null) {
                        addEdit(edits, occupied, text, "PREPOSITION_GERUND",
                            start, base + tokens[i + 2].getEndPos(),
                            tokens[i].getToken() + " of " + ing);
                        continue;
                    }
                }

                // 5. Additional high-accuracy grammar rules
                if (w.equals("there") && (next.equals("is") || next.equals("was")) && i + 3 < tokens.length) {
                    boolean pluralCount = PLURAL_QUANTIFIERS.contains(next2) || next2.matches("\\d+") && !next2.equals("1");
                    int nounIdx = i + 3;
                    if (next2.equals("a") && i + 4 < tokens.length && lower(tokens[i + 3]).equals("few")) {
                        pluralCount = true;
                        nounIdx = i + 4;
                    } else if (next2.matches("too|so") && i + 4 < tokens.length && lower(tokens[i + 3]).equals("many")) {
                        pluralCount = true;
                        nounIdx = i + 4;
                    }
                    boolean possessiveAfter = nounIdx + 1 < tokens.length && tokens[nounIdx + 1].getToken().startsWith("'");
                    if (pluralCount && !possessiveAfter && nounIdx < tokens.length &&
                        (tokens[nounIdx].hasPosTag("NNS") ||
                         (nounIdx + 1 < tokens.length && tokens[nounIdx + 1].hasPosTag("NNS")))) {
                        addEdit(edits, occupied, text, "THERE_AGREEMENT",
                            base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(),
                            next.equals("is") ? "are" : "were");
                        continue;
                    }
                }
                if (INDEFINITE_PRONOUNS.contains(w) && !INDEFINITE_GUARD_PREV.contains(prev) &&
                    next.matches("are|were|have|do")) {
                    boolean subjunctiveWere = next.equals("were") &&
                        (prev.matches("if|wish|suppose|whether|though") ||
                         prev2.matches("if|wish|suppose|as"));
                    if (!subjunctiveWere) {
                        String fixed = switch (next) {
                            case "are" -> "is";
                            case "were" -> "was";
                            case "have" -> "has";
                            default -> "does";
                        };
                        addEdit(edits, occupied, text, "INDEFINITE_PRONOUN_AGREEMENT",
                            base + tokens[i + 1].getStartPos(), base + tokens[i + 1].getEndPos(), fixed);
                        continue;
                    }
                }
                if (INDEFINITE_PRONOUNS.contains(w) && !INDEFINITE_GUARD_PREV.contains(prev) &&
                    !prev.matches("to|not|n't|never") && i + 1 < tokens.length &&
                    INDEFINITE_BASE_VERBS.contains(next)) {
                    var vTok = tokens[i + 1];
                    if ((vTok.hasPosTag("VB") || vTok.hasPosTag("VBP")) &&
                        !vTok.hasPosTag("VBD") && !vTok.hasPosTag("VBN") && !vTok.hasPosTag("VBZ")) {
                        addUncertain(edits, occupied, text,
                            base + vTok.getStartPos(), base + vTok.getEndPos());
                        continue;
                    }
                }
                if (w.equals("one") && next.equals("of") &&
                    next2.matches("the|my|your|his|her|our|their|these|those") && i + 3 < tokens.length) {
                    int nIdx = i + 3;
                    if (nIdx + 1 < tokens.length && tokens[nIdx].hasPosTag("JJ") &&
                        !tokens[nIdx].hasPosTag("NN")) {
                        nIdx++;
                    }
                    if (nIdx < tokens.length) {
                        var noun = tokens[nIdx];
                        boolean singularCountable = noun.hasPosTag("NN") &&
                            !noun.hasPosTag("NNS") && !noun.hasPosTag("NN:UN") &&
                            !noun.hasPosTag("NN:U") && !noun.hasPosTagStartingWith("NNP") &&
                            !noun.hasPosTag("VBG") &&
                            !COLLECTIVE_NOUNS.contains(lower(noun));
                        boolean compoundNext = nIdx + 1 < tokens.length &&
                            (tokens[nIdx + 1].hasPosTagStartingWith("NN") ||
                             tokens[nIdx + 1].getToken().startsWith("'"));
                        if (singularCountable && !compoundNext) {
                            String plural = synthesize(synth, noun, "NN", "NNS", false);
                            if (plural != null && !plural.equals(lower(noun))) {
                                addEdit(edits, occupied, text, "ONE_OF_PLURAL",
                                    base + noun.getStartPos(), base + noun.getEndPos(), plural);
                                continue;
                            }
                        }
                    }
                }
                if (w.equals("been") && prev.matches("have|has|had|'ve|'s|'d") && i + 1 < tokens.length) {
                    var vTok = tokens[i + 1];
                    String vl = lower(vTok);
                    boolean humanSubject = prev2.matches("i|we|you|he|she|they") ||
                        (i > 2 && tokens[i - 2].hasPosTag("NNP")) ||
                        (prev.matches("have|has|had") && i > 2 &&
                         (tokens[i - 2].getToken().matches("(?i)i|we|you|he|she|they") ||
                          tokens[i - 2].hasPosTag("NNP")));
                    boolean isIntrans = INTRANSITIVE_PROGRESSIVE_VERBS.contains(vl);
                    boolean pureVb = vTok.hasPosTag("VB") && !vTok.hasPosTag("VBN") &&
                        !vTok.hasPosTag("VBG") && !vTok.hasPosTag("JJ") &&
                        !vTok.hasPosTagStartingWith("NN");
                    if (humanSubject && (isIntrans || (pureVb && !PASSIVE_BASE_VERBS.contains(vl))) &&
                        !vTok.hasPosTag("VBN") && !vTok.hasPosTag("VBG")) {
                        String ing = synthesize(synth, vTok, "VB", "VBG", isIntrans);
                        if (ing != null && !ing.equals(vl)) {
                            addEdit(edits, occupied, text, "HAVE_BEEN_VBG",
                                base + vTok.getStartPos(), base + vTok.getEndPos(), ing);
                            continue;
                        }
                    } else if (!vTok.hasPosTag("VBN") && !vTok.hasPosTag("VBG") &&
                               ((vTok.hasPosTag("VB") &&
                                 !vTok.hasPosTag("JJ") && !vTok.hasPosTag("IN") &&
                                 !vTok.hasPosTag("RB") && !vTok.hasPosTag("TO") &&
                                 !vTok.hasPosTag("DT") && !vTok.hasPosTag("PRP") &&
                                 !vTok.hasPosTag("MD") && !vTok.hasPosTag("CC")) ||
                                PASSIVE_BASE_VERBS.contains(vl) ||
                                ACTION_VERBS.contains(vl))) {
                        addUncertain(edits, occupied, text,
                            base + vTok.getStartPos(), base + vTok.getEndPos());
                        continue;
                    }
                }
                if (i == 1 && w.equals("their") && THEIR_ACTION_VBG.contains(next)) {
                    boolean hasFiniteVerb = false;
                    for (int k = i + 2; k < tokens.length; k++) {
                        var t = tokens[k];
                        boolean coreAux = lower(t).matches("am|is|are|was|were|has|have|had|do|does|did|will|would|can|could|should|must|may|might");
                        if (coreAux || ((t.hasPosTag("VBZ") || t.hasPosTag("VBP") || t.hasPosTag("VBD") || t.hasPosTag("MD")) &&
                            !t.hasPosTag("RB") && !t.hasPosTag("IN") && !t.hasPosTag("DT"))) {
                            hasFiniteVerb = true;
                            break;
                        }
                    }
                    if (!hasFiniteVerb) {
                        addEdit(edits, occupied, text, "THEIR_THEYRE_VBG", start, end, "they're");
                        continue;
                    }
                }
                if (w.equals("told") && next.equals("that") &&
                    !BE_FORMS.contains(prev) && !BE_FORMS.contains(prev2) && !BE_FORMS.contains(prev3) &&
                    i + 2 < tokens.length &&
                    !(tokens[i + 2].hasPosTag("NN") || tokens[i + 2].hasPosTag("NNS") ||
                      tokens[i + 2].hasPosTag("JJ"))) {
                    addEdit(edits, occupied, text, "TOLD_THAT", start, end, "said");
                    continue;
                }
                if (w.equals("made") && OBJECT_PRONOUNS.contains(next) && next2.equals("to") &&
                    i + 3 < tokens.length && tokens[i + 3].hasPosTag("VB")) {
                    addEdit(edits, occupied, text, "MAKE_TO_INF",
                        base + tokens[i + 1].getStartPos(), base + tokens[i + 3].getEndPos(),
                        tokens[i + 1].getToken() + " " + tokens[i + 3].getToken());
                    continue;
                }
                if (w.equals("attach") && (prev.equals("find") || prev.matches("is|are|was|were|be|been"))) {
                    addEdit(edits, occupied, text, "FIND_ATTACH", start, end, "attached");
                    continue;
                }

                // 6. Context-aware homophones
                if (w.equals("there") && THERE_PREP_PREV.contains(prev) && i + 1 < tokens.length &&
                    !TIME_ADVERBS.contains(next) && !INDEFINITE_PRONOUNS.contains(next) &&
                    !next.matches("tonight|right|back|while|till|until|home|people|guys|man|bro|dude|folks|sir|please|anyway|instead|alone|left|inside|outside|down|up|fast|still|yet|now|soon|later|earlier|again|already|too") &&
                    (tokens[i + 1].hasPosTag("NN") || tokens[i + 1].hasPosTag("NNS") || tokens[i + 1].hasPosTag("NN:UN")) &&
                    !tokens[i + 1].hasPosTag("VBZ") && !tokens[i + 1].hasPosTag("VBD") &&
                    !tokens[i + 1].hasPosTag("RB") && !tokens[i + 1].hasPosTag("IN") &&
                    !tokens[i + 1].hasPosTag("CC") && !tokens[i + 1].hasPosTag("WRB") &&
                    !tokens[i + 1].hasPosTag("WDT") && !tokens[i + 1].hasPosTag("PRP") &&
                    !tokens[i + 1].hasPosTag("DT") && !tokens[i + 1].hasPosTag("UH") &&
                    !tokens[i + 1].hasPosTag("MD") && !tokens[i + 1].hasPosTag("TO")) {
                    addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "their");
                    continue;
                }
                if (w.equals("they") && next.equals("'re") && i + 3 < tokens.length &&
                    THEYRE_POSS_NOUNS.contains(next2) &&
                    lower(tokens[i + 3]).matches("is|was|has|had|will|would|can|could|looks|needs|works|arrived|failed|broke|stopped|started")) {
                    addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT",
                        start, base + tokens[i + 1].getEndPos(), "their");
                    continue;
                }
                if (w.equals("their") && (i == 1 || CLAUSE_STARTERS.contains(prev)) &&
                    next.matches("is|are|was|were")) {
                    addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "there");
                    continue;
                }
                if (w.equals("your") && (i == 1 || CLAUSE_STARTERS.contains(prev)) && i + 1 < tokens.length) {
                    boolean nextFollowedByNoun = i + 2 < tokens.length &&
                        (tokens[i + 2].hasPosTag("NN") || tokens[i + 2].hasPosTag("NNS") ||
                         tokens[i + 2].hasPosTag("NN:U") || tokens[i + 2].hasPosTag("NN:UN") ||
                         tokens[i + 2].hasPosTag("JJ"));
                    boolean nounIdiom = (next.equals("kind") && next2.equals("of")) ||
                        (next.equals("right") && (next2.equals("of") || next2.equals("to")));
                    if (YOURE_PREDICATES.contains(next) && !nextFollowedByNoun && !nounIdiom) {
                        addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "you're");
                        continue;
                    }
                    if (THEIR_ACTION_VBG.contains(next)) {
                        boolean hasFinite = false;
                        for (int k = i + 2; k < tokens.length; k++) {
                            var t = tokens[k];
                            boolean coreAux = lower(t).matches("am|is|are|was|were|has|have|had|do|does|did|will|would|can|could|should|must|may|might");
                            if (coreAux || ((t.hasPosTag("VBZ") || t.hasPosTag("VBP") || t.hasPosTag("VBD") || t.hasPosTag("MD")) &&
                                !t.hasPosTag("RB") && !t.hasPosTag("IN") && !t.hasPosTag("DT"))) {
                                hasFinite = true;
                                break;
                            }
                        }
                        if (!hasFinite) {
                            addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "you're");
                            continue;
                        }
                    }
                }
                if (w.equals("you") && next.equals("'re") && i + 2 < tokens.length &&
                    YOURE_POSS_NOUNS.contains(next2)) {
                    boolean finiteAfter = i + 3 < tokens.length &&
                        lower(tokens[i + 3]).matches("is|are|was|were|has|have|had|will|would|can|could|needs|looks|works|arrived|came|went|failed");
                    if (YOURE_PREV_WORDS.contains(prev) || finiteAfter) {
                        addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT",
                            start, base + tokens[i + 1].getEndPos(), "your");
                        continue;
                    }
                }
                if (w.equals("its") && i + 1 < tokens.length &&
                    (i == 1 || CLAUSE_STARTERS.contains(prev) || ITS_CONTRACTION_ATTITUDE_PREV.contains(prev))) {
                    boolean nounAfter = i + 2 < tokens.length &&
                        (tokens[i + 2].hasPosTag("NN") || tokens[i + 2].hasPosTag("NNS") ||
                         tokens[i + 2].hasPosTag("NN:UN") || tokens[i + 2].hasPosTag("NN:U"));
                    if (ITS_CONTRACTION_STRICT_NEXT.contains(next) ||
                        (next.equals("time") && next2.matches("to|for")) ||
                        ((ITS_CONTRACTION_NOUN_GUARD_NEXT.contains(next) || ITS_CONTRACTION_ADJ.contains(next)) && !nounAfter)) {
                        addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "it's");
                        continue;
                    }
                }
                if (w.equals("it") && next.equals("'s") && ITS_ATTR_PREV.contains(prev) &&
                    i + 2 < tokens.length && ITS_ATTR_NOUNS.contains(next2)) {
                    addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT",
                        start, base + tokens[i + 1].getEndPos(), "its");
                    continue;
                }
                if (w.equals("then") && COMPARATIVE_WORDS.contains(prev) && !next.equals("than")) {
                    addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "than");
                    continue;
                }
                if (w.equals("to") && i + 1 < tokens.length) {
                    boolean nounAfter = i + 2 < tokens.length &&
                        (tokens[i + 2].hasPosTag("NN") || tokens[i + 2].hasPosTag("NNS") ||
                         tokens[i + 2].hasPosTagStartingWith("NNP"));
                    boolean compAfterMuch = next.equals("much") && i + 2 < tokens.length &&
                        (tokens[i + 2].hasPosTag("JJR") || tokens[i + 2].hasPosTag("RBR") ||
                         next2.matches("more|less|better|worse|higher|lower|faster|slower|bigger|smaller|easier|harder"));
                    if (((next.equals("much") && !compAfterMuch) || next.equals("many")) &&
                        (i == 1 || TOO_MUCH_PREV.contains(prev))) {
                        addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "too");
                        continue;
                    }
                    if (TOO_ADJ.contains(next) && TOO_PREV.contains(prev) && !nounAfter) {
                        addEdit(edits, occupied, text, "HOMOPHONE_CONTEXT", start, end, "too");
                        continue;
                    }
                }

                // 7. Irregular past participles after have/has/had
                boolean hasAux = prev.matches("have|has|had|'ve|'d") ||
                    (prev.equals("'s") && prev2.matches("he|she|it|who|that"));
                boolean hasAuxAdv = prev.matches("not|n't|never|already|just|always|still") &&
                    (prev2.matches("have|has|had|'ve|'d") || (prev2.equals("'s") && i > 3 && lower(tokens[i - 3]).matches("he|she|it|who|that")));
                if ((hasAux || hasAuxAdv) && IRREGULAR_PAST_TO_PARTICIPLE.containsKey(w)) {
                    boolean ambiguousS = (prev.equals("'s") || prev2.equals("'s")) && w.matches("saw|rose|fell|broke|woke");
                    boolean woodworking = w.equals("saw") &&
                        (next.matches("wood|logs?|boards?|trees?|branch|branches|planks?|timber|pipes?|metal") ||
                         next2.matches("wood|logs?|boards?|trees?|branch|branches|planks?|timber|pipes?|metal"));
                    if (!ambiguousS && !woodworking) {
                        addEdit(edits, occupied, text, "IRREGULAR_PARTICIPLE",
                            start, end, IRREGULAR_PAST_TO_PARTICIPLE.get(w));
                        continue;
                    }
                }

                // 8. Progressive after was/were
                if ((w.equals("was") || w.equals("were")) && i + 1 < tokens.length &&
                    WAS_WERE_VERBS.contains(next)) {
                    boolean ambiguousNoun = WAS_WERE_NOUN_AMBIGUOUS.contains(next) &&
                        (i + 2 >= tokens.length ||
                         tokens[i + 2].getToken().matches("[.,!?;:-]") ||
                         prev.matches("it|that|this|what|all|focus|goal|need|result|thing|everything|nothing"));
                    if (!ambiguousNoun) {
                        var vTok = tokens[i + 1];
                        String ing = synthesize(synth, vTok, "VB", "VBG", true);
                        if (ing != null && !ing.equals(next)) {
                            addEdit(edits, occupied, text, "WAS_WERE_VBG",
                                base + vTok.getStartPos(), base + vTok.getEndPos(), ing);
                            continue;
                        }
                    }
                }

                // 8b. Uncertain grammar patterns escalated to AI
                if (w.matches("know|ask|wonder|check|see|explain|remember|forget|understand|sure|clear|tell")) {
                    int whIdx = i + 1;
                    if (w.equals("tell")) {
                        if (i + 1 < tokens.length && next.matches("me|us|him|her|them|you")) {
                            whIdx = i + 2;
                        } else {
                            whIdx = -1;
                        }
                    }
                    if (whIdx > 0 && whIdx + 2 < tokens.length) {
                        String wh = lower(tokens[whIdx]);
                        String aux = lower(tokens[whIdx + 1]);
                        String subj = lower(tokens[whIdx + 2]);
                        boolean badDoOrder = wh.matches("what|where|when|why|how") &&
                            aux.matches("do|does|did") &&
                            subj.matches("i|you|we|they|he|she|it|the|this|that|my|your|our|their");
                        boolean badBeOrder = wh.matches("where|when|why|how") &&
                            aux.matches("is|are|was|were") &&
                            subj.matches("the|a|an|this|that|these|those|my|your|his|her|our|their|i|you|we|they|he|she|it");
                        if (badDoOrder || badBeOrder) {
                            addUncertain(edits, occupied, text,
                                base + tokens[whIdx].getStartPos(), base + tokens[whIdx + 1].getEndPos());
                            continue;
                        }
                    }
                }
                if (w.equals("used") && next.equals("to") && i + 2 < tokens.length &&
                    tokens[i + 2].hasPosTag("VBG") &&
                    !BE_FORMS.contains(prev) && !BE_FORMS.contains(prev2) &&
                    !prev.matches("get|gets|got|gotten|getting|become|becomes|became|grow|grows|grew|not|n't|never|already|still|also|just")) {
                    addUncertain(edits, occupied, text, start, base + tokens[i + 2].getEndPos());
                    continue;
                }
            }

            // 8c. Double conjunction check (escalate to AI)
            boolean hasSubordAlthough = false;
            boolean hasSubordBecause = tokens.length > 1 && lower(tokens[1]).equals("because");
            boolean sawComma = false;
            for (int i = 1; i < tokens.length; i++) {
                String tl = lower(tokens[i]);
                if (tl.equals("although") || tl.equals("though")) {
                    hasSubordAlthough = true;
                } else if (tl.equals(",")) {
                    sawComma = true;
                } else if (sawComma && tl.equals("but") && hasSubordAlthough) {
                    addUncertain(edits, occupied, text,
                        base + tokens[i].getStartPos(), base + tokens[i].getEndPos());
                    break;
                } else if (sawComma && tl.equals("so") && hasSubordBecause) {
                    addUncertain(edits, occupied, text,
                        base + tokens[i].getStartPos(), base + tokens[i].getEndPos());
                    break;
                }
            }

            // 9. Past-tense mismatch diagnostic (prevents false AI escalation on valid past tense)
            int markerIdx = -1;
            for (int i = 1; i < tokens.length; i++) {
                String tl = lower(tokens[i]);
                String ntl = i + 1 < tokens.length ? lower(tokens[i + 1]) : "";
                if (tl.equals("yesterday") ||
                    (tl.equals("last") && ntl.matches("week|night|month|year")) ||
                    (tl.equals("ago") && i > 2 && lower(tokens[i - 1]).matches("minutes?|hours?|days?|weeks?|months?|years?"))) {
                    markerIdx = i;
                    break;
                }
            }
            if (markerIdx > 0) {
                int scanEnd = markerIdx < 3 ? tokens.length : markerIdx;
                for (int i = 1; i < scanEnd; i++) {
                    var t = tokens[i];
                    String tl = lower(t);
                    String pl = i > 1 ? lower(tokens[i - 1]) : "";
                    if (pl.matches("will|would|can|could|should|must|may|might|to|do|does|did|didn't|don't|doesn't")) continue;
                    boolean subjectBefore = pl.matches("i|you|we|they|he|she|it") ||
                        (i > 1 && tokens[i - 1].hasPosTagStartingWith("NN"));
                    if (subjectBefore && !t.hasPosTag("VBD") && !t.hasPosTag("VBN") &&
                        (t.hasPosTag("VBZ") || t.hasPosTag("VBP")) &&
                        !tl.matches("am|is|are")) {
                        int s = base + t.getStartPos();
                        int e = base + t.getEndPos();
                        if (!overlaps(s, e, occupied)) {
                            edits.add(Map.of("rule", "PAST_TENSE_MISMATCH", "category", "GRAMMAR",
                                "start", s, "end", e, "options", List.of()));
                            occupied.add(new int[]{s, e});
                        }
                        break;
                    }
                }
            }
            base += sentence.getText().length();
        }
        return edits;
    }

    private static boolean isCommonTitleWord(JLanguageTool checker, String word) {
        if (word == null || !word.matches("[A-Z][a-z]{4,}")) return false;
        try {
            var sents = checker.analyzeText(word);
            if (sents.isEmpty()) return false;
            var tokens = sents.get(0).getTokensWithoutWhitespace();
            if (tokens.length < 2) return false;
            boolean commonPos = false;
            for (var reading : tokens[1].getReadings()) {
                String pos = reading.getPOSTag();
                if (pos == null) continue;
                if (pos.equals("NNP") || pos.equals("NNPS")) return false;
                if (pos.matches("(JJ|RB|VB|NN|IN|DT|CC|MD|PRP|UH|WP|WRB|WDT|CD).*")) {
                    commonPos = true;
                }
            }
            return commonPos;
        } catch (IOException ignored) {
            return false;
        }
    }

    public static void main(String[] args) throws Exception {
        var output = new PrintWriter(System.out, true, UTF_8);
        System.setOut(System.err);
        var input = new BufferedReader(new InputStreamReader(System.in, UTF_8));
        var lang = Languages.getLanguageForShortCode("en-US");
        var checker = new JLanguageTool(lang);
        var synth = lang.getSynthesizer();
        var json = new Gson();
        checker.check("Ready.");
        output.println("READY");
        String line;
        while ((line = input.readLine()) != null) {
            try {
                String text = json.fromJson(line, String.class);
                var rules = checker.check(text);
                var matches = agreement(checker, text, rules);
                if (!matches.isEmpty()) {
                    output.println(json.toJson(matches));
                    continue;
                }
                var sentences = checker.analyzeText(text);
                var occupied = new ArrayList<int[]>();
                var beenSpans = new ArrayList<int[]>();
                for (RuleMatch match : rules) {
                    var rule = match.getRule();
                    var options = match.getSuggestedReplacements();
                    String ruleId = rule.getId();
                    if (ruleId.equals("ADMIT_ENJOY_VB")) {
                        int mStart = match.getFromPos();
                        int mEnd = match.getToPos();
                        int sBase = 0;
                        boolean isPassiveInf = false;
                        boolean isParticiplePassive = false;
                        for (var sentence : sentences) {
                            int sLen = sentence.getText().length();
                            if (mStart >= sBase && mStart < sBase + sLen) {
                                var tokens = sentence.getTokensWithoutWhitespace();
                                int matchIdx = -1;
                                for (int i = 1; i < tokens.length; i++) {
                                    int ts = sBase + tokens[i].getStartPos();
                                    int te = sBase + tokens[i].getEndPos();
                                    if (ts == mStart) matchIdx = i;
                                    if (ts >= mStart && te <= mEnd && lower(tokens[i]).equals("to") &&
                                        i + 1 < tokens.length && lower(tokens[i + 1]).equals("be")) {
                                        isPassiveInf = true;
                                    }
                                }
                                if (matchIdx > 0 && !isPassiveInf) {
                                    var mTok = tokens[matchIdx];
                                    boolean isParticiple = mTok.hasPosTag("VBN") ||
                                        lower(mTok).matches("recommended|suggested|advised|admitted|appreciated|avoided|delayed|practiced|risked|denied|discussed|imagined|disliked|kept|tolerated|enjoyed|minded|missed|resented|resisted|finished|postponed");
                                    boolean hasPassiveBe = false;
                                    for (int k = matchIdx - 1; k >= 1; k--) {
                                        String kl = lower(tokens[k]);
                                        if (kl.matches("[.!?,;:]")) break;
                                        if (BE_FORMS.contains(kl) || kl.matches("'m|'s|'re")) {
                                            hasPassiveBe = true;
                                            break;
                                        }
                                    }
                                    isParticiplePassive = isParticiple && hasPassiveBe;
                                }
                                break;
                            }
                            sBase += sLen;
                        }
                        if (isPassiveInf) {
                            continue;
                        }
                        if (isParticiplePassive) {
                            var entry = new LinkedHashMap<String, Object>();
                            entry.put("rule", ruleId);
                            entry.put("category", "GRAMMAR");
                            entry.put("start", mStart);
                            entry.put("end", mEnd);
                            entry.put("options", List.of());
                            matches.add(entry);
                            occupied.add(new int[]{mStart, mEnd});
                            continue;
                        }
                    }
                    if (ruleId.equals("THERE_THEIR")) {
                        int mStart = match.getFromPos();
                        int sBase = 0;
                        boolean falseClause = false;
                        for (var sentence : sentences) {
                            int sLen = sentence.getText().length();
                            if (mStart >= sBase && mStart < sBase + sLen) {
                                var tokens = sentence.getTokensWithoutWhitespace();
                                for (int i = 1; i < tokens.length; i++) {
                                    if (sBase + tokens[i].getStartPos() == mStart && i + 1 < tokens.length) {
                                        String nextTok = lower(tokens[i + 1]);
                                        if (nextTok.matches("while|till|until|when|before|after|since|because|unless|though|although|if")) {
                                            falseClause = true;
                                        }
                                        break;
                                    }
                                }
                                break;
                            }
                            sBase += sLen;
                        }
                        if (falseClause) continue;
                    }
                    if (ruleId.equals("COMPARISONS_THEN")) {
                        int mEnd = match.getToPos();
                        int sBase = 0;
                        boolean followedByThan = false;
                        for (var sentence : sentences) {
                            int sLen = sentence.getText().length();
                            if (mEnd >= sBase && mEnd <= sBase + sLen) {
                                var tokens = sentence.getTokensWithoutWhitespace();
                                for (int i = 1; i < tokens.length; i++) {
                                    if (sBase + tokens[i].getStartPos() >= mEnd) {
                                        if (lower(tokens[i]).equals("than")) followedByThan = true;
                                        break;
                                    }
                                }
                                break;
                            }
                            sBase += sLen;
                        }
                        if (followedByThan) continue;
                    }
                    if (ruleId.equals("IT_IS") && !options.isEmpty() && options.get(0).equalsIgnoreCase("it's")) {
                        int mStart = match.getFromPos();
                        int sBase = 0;
                        boolean skipItIs = false;
                        for (var sentence : sentences) {
                            int sLen = sentence.getText().length();
                            if (mStart >= sBase && mStart < sBase + sLen) {
                                var tokens = sentence.getTokensWithoutWhitespace();
                                for (int i = 1; i < tokens.length; i++) {
                                    if (sBase + tokens[i].getStartPos() == mStart) {
                                        if (i > 1) {
                                            String p = lower(tokens[i - 1]);
                                            if (!CLAUSE_STARTERS.contains(p) && !ITS_CONTRACTION_ATTITUDE_PREV.contains(p)) {
                                                skipItIs = true;
                                            }
                                        }
                                        break;
                                    }
                                }
                                break;
                            }
                            sBase += sLen;
                        }
                        if (skipItIs) continue;
                    }
                    if (ruleId.equals("YOUR_NN")) {
                        int mStart = match.getFromPos();
                        int sBase = 0;
                        boolean afterClauseVerb = false;
                        for (var sentence : sentences) {
                            int sLen = sentence.getText().length();
                            if (mStart >= sBase && mStart < sBase + sLen) {
                                var tokens = sentence.getTokensWithoutWhitespace();
                                for (int i = 1; i < tokens.length; i++) {
                                    if (sBase + tokens[i].getStartPos() == mStart) {
                                        if (i > 1 && lower(tokens[i - 1]).matches("heard|think|thought|know|knew|said|say|says|told|believe|guess|hope|mean|sure|glad|happy|sorry|afraid|notice|noticed|see|saw|found|realized|realised|assume|assumed|suppose|supposed")) {
                                            afterClauseVerb = true;
                                        }
                                        break;
                                    }
                                }
                                break;
                            }
                            sBase += sLen;
                        }
                        if (afterClauseVerb) {
                            var entry = new LinkedHashMap<String, Object>();
                            entry.put("rule", ruleId);
                            entry.put("category", "GRAMMAR");
                            entry.put("start", mStart);
                            entry.put("end", match.getToPos());
                            entry.put("options", List.of());
                            matches.add(entry);
                            occupied.add(new int[]{mStart, match.getToPos()});
                            continue;
                        }
                    }
                    if (ruleId.equals("SAVE_SAFE")) {
                        int mStart = match.getFromPos();
                        int sBase = 0;
                        boolean afterBeen = false;
                        for (var sentence : sentences) {
                            int sLen = sentence.getText().length();
                            if (mStart >= sBase && mStart < sBase + sLen) {
                                var tokens = sentence.getTokensWithoutWhitespace();
                                for (int i = 1; i < tokens.length; i++) {
                                    if (sBase + tokens[i].getStartPos() == mStart) {
                                        String p1 = i > 1 ? lower(tokens[i - 1]) : "";
                                        String p2 = i > 2 ? lower(tokens[i - 2]) : "";
                                        if (p1.equals("been") ||
                                            (p2.equals("been") && p1.matches("not|never|already|just|still"))) {
                                            afterBeen = true;
                                        }
                                        break;
                                    }
                                }
                                break;
                            }
                            sBase += sLen;
                        }
                        if (afterBeen) {
                            var entry = new LinkedHashMap<String, Object>();
                            entry.put("rule", ruleId);
                            entry.put("category", "GRAMMAR");
                            entry.put("start", mStart);
                            entry.put("end", match.getToPos());
                            entry.put("options", List.of());
                            matches.add(entry);
                            occupied.add(new int[]{mStart, match.getToPos()});
                            continue;
                        }
                    }
                    var entry = new LinkedHashMap<String, Object>();
                    entry.put("rule", ruleId);
                    entry.put("category", rule.getCategory().getId().toString());
                    entry.put("start", match.getFromPos());
                    entry.put("end", match.getToPos());
                    entry.put("options", options.subList(0, Math.min(2, options.size())));
                    if (ruleId.equals("MORFOLOGIK_RULE_EN_US") && !options.isEmpty()) {
                        String orig = text.substring(match.getFromPos(), match.getToPos());
                        if (orig.matches("[A-Z][a-z]{4,}") && isCommonTitleWord(checker, options.get(0))) {
                            entry.put("commonWord", true);
                        }
                    }
                    matches.add(entry);
                    if ((ruleId.equals("BEEN_PART_AGREEMENT") || ruleId.equals("PRP_HAVE_VB")) &&
                        options.size() > 1) {
                        beenSpans.add(new int[]{match.getFromPos(), match.getToPos()});
                    } else {
                        occupied.add(new int[]{match.getFromPos(), match.getToPos()});
                    }
                }
                var extras = extraGrammar(synth, sentences, text, occupied);
                for (Object extraObj : extras) {
                    @SuppressWarnings("unchecked")
                    var extra = (Map<String, Object>) extraObj;
                    int es = (int) extra.get("start");
                    int ee = (int) extra.get("end");
                    if ("WAS_WERE_VBG".equals(extra.get("rule")) ||
                        "IRREGULAR_PARTICIPLE".equals(extra.get("rule"))) {
                        matches.removeIf(mObj -> {
                            @SuppressWarnings("unchecked")
                            var m = (Map<String, Object>) mObj;
                            String rid = (String) m.get("rule");
                            return ("BEEN_PART_AGREEMENT".equals(rid) || "PRP_HAVE_VB".equals(rid)) &&
                                es < (int) m.get("end") && ee > (int) m.get("start");
                        });
                    } else if (overlaps(es, ee, beenSpans)) {
                        continue;
                    }
                    matches.add(extra);
                }
                output.println(json.toJson(matches));
            } catch (Exception ignored) {
                output.println("null");
            }
        }
    }
}
