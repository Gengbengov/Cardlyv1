-- Freeze the 712 terms whose canonical level differs from at least one
-- legacy Oxford topic. The remaining words stay at their original level.
-- The keys use the same display spelling as the old study submissions.
CREATE TABLE course_level_0018 (term TEXT PRIMARY KEY, level TEXT NOT NULL);
INSERT INTO course_level_0018 SELECT value, 'a1' FROM json_each('[
  "able","accept","accident","account","act","address","admire","admit","adult","advance",
  "advantage","adventure","after","against","age","all","allow","almost","alone","along",
  "already","although","among","amount","any","appear","arm","army","arrange","as",
  "asleep","attack","attempt","attend","attitude","available","average","back","battle","bear",
  "before","belong","best","better","between","bill","blood","board","book","borrow",
  "bottom","branch","brave","breathe","bridge","but","by","calm","can","captain",
  "care","careful","careless","case","catch","cause","central","centre","certain","certainly",
  "chain","chair","chance","character","charge","chart","cheap","check","chief","choice",
  "church","cigarette","circle","clear","climb","close","cloth","cloud","coal","coast",
  "coin","collect","comfort","comfortable","condition","confirm","consider","consist","contain","continue",
  "control","cook","cool","copy","corner","cottage","count","court","cover","crazy",
  "cream","crime","cross","crowd","cry","cut","damage","dark","date","dead",
  "deal","dear","death","decision","declare","deep","defend","degree","delay","demand",
  "department","depend","desert","destroy","detail","direct","direction","discover","distance","divide",
  "document","double","doubt","downstairs","dream","drive","drop","dry","dust","duty",
  "earn","earth","edge","education","effect","effort","either","enemy","engine","enter",
  "equal","escape","especially","even","everywhere","exact","examine","except","exchange","expect",
  "experience","express","expression","extra","face","factory","fail","fall","far","farm",
  "fat","feel","field","fight","film","final","fine","finger","finish","fire",
  "first","fish","flat","fly","foreign","free","fresh","fun","future","garage",
  "gas","gate","general","gentle","gentleman","gift","glad","go","goal","gold",
  "good","government","ground","guard","guest","guide","gun","half","hand","hate",
  "have","head","heart","heavy","hide","high","his","hold","hole","home",
  "hope","house","ill","illegal","illness","image","immediately","import","impossible","increase",
  "indeed","independent","individual","industry","influence","inform","injure","insect","inside","instead",
  "instrument","intelligent","international","invite","iron","it","joke","jump","just","key",
  "kill","kind","knife","lake","land","last","later","law","leader","leave",
  "less","lie","light","like","line","little","live","local","look","low",
  "make","map","march","mark","market","marriage","marry","material","may","measure",
  "medicine","metal","middle","mind","mine","minute","mistake","model","moon","move",
  "nature","necessary","need","negative","nervous","next","noise","note","now","number",
  "object","obtain","ocean","offer","oil","once","operation","outside","own","pain",
  "pass","passenger","past","path","patient","pay","peace","peaceful","perform","perhaps",
  "petrol","photograph","picture","pile","pity","place","plain","plant","plate","pleasant",
  "please","pleasure","plenty","point","politics","position","positive","pour","power","present",
  "president","press","price","prison","private","prize","produce","profit","project","promise",
  "protect","proud","prove","provide","public","pull","purpose","question","race","raise",
  "rather","reach","receive","recent","recently","record","reduce","refuse","regard","regular",
  "relationship","religion","remain","remove","repair","repeat","replace","reply","report","request",
  "respect","responsible","rest","result","ride","ring","rise","risk","rock","roll",
  "rough","round","routine","row","rule","run","rush","safe","save","say",
  "score","search","season","seat","second","secret","secretary","seem","sense","sentence",
  "series","serious","serve","service","set","several","shall","shape","share","sharp",
  "ship","shoot","shoulder","shut","side","sign","silver","simple","since","single",
  "size","sky","sleep","slow","smart","smell","smile","smoke","smooth","society",
  "soft","soldier","somewhere","sound","speech","speed","spell","spoil","spot","spread",
  "spring","square","stand","star","start","state","stay","steal","step","still",
  "stone","store","straight","strange","subject","successful","such","suddenly","suggest","suit",
  "supply","support","sure","surface","sweet","swim","system","talk","taste","temperature",
  "text","that","thick","thin","third","this","though","time","title","top",
  "touch","trade","train","trip","trouble","trust","try","type","upon","upstairs",
  "use","usual","valley","value","variety","various","very","view","virus","voice",
  "vote","wait","war","warm","wash","water","way","welcome","well","while",
  "whose","wild","will","win","wish","wood","wrong","young"
]');
INSERT INTO course_level_0018 SELECT value, 'a2' FROM json_each('[
  "appointment","award","bar","basket","beat","benefit","blanket","blow","burn","coach",
  "comment","credit","criminal","curtain","daily","discount","driving","empty","experiment","extreme",
  "fear","feature","feed","fever","figure","fit","fix","following","forward","further",
  "hurt","ideal","knock","lead","level","major","mention","menu","musical","narrow",
  "national","neither","normal","novel","original","pack","pick","pop","portion","print",
  "process","professional","program","progress","push","rate","receipt","sail","schedule","screen",
  "separate","shake","shelf","sort","spicy","stage","structure","survey","target","term",
  "tip","tonight","tour","track","transport","wave","weekend","whole","wind","worry",
  "worse","worst","yet"
]');
INSERT INTO course_level_0018 SELECT value, 'b1' FROM json_each('[
  "academic","alarm","attachment","border","browser","challenge","colleague","complex","content","current",
  "download","drought","employee","employer","favour","file","fold","forgive","fuel","full-time",
  "function","grade","hire","host","hunt","issue","latest","litter","medium","net",
  "official","package","part-time","plot","plus","pollution","range","recycle","rumour","salary",
  "sample","shift","stuff","supervisor","switch","total","whatever","wildlife","worth"
]');
INSERT INTO course_level_0018 SELECT value, 'b2' FROM json_each('[
  "acid","adaptation","alien","allocate","alternative","audience","bat","circulate","claim","compromise",
  "consequence","coordinate","counter","craft","delegate","deposit","distort","dynamic","evidence","exit",
  "extract","headline","hook","implementation","intellectual","misleading","overlook","principal","quote","reasoning",
  "spare","tackle","terminal","trace","trigger","verify"
]');
INSERT INTO course_level_0018 SELECT value, 'c1' FROM json_each('[
  "convey","deliberately","framework","hypothesis","incentive","infer"
]');

-- Keep every original row, including both spellings and the individual
-- repetition dates for words that occurred in more than one source. The
-- snapshot keeps the original user and deck foreign keys. The active table
-- keeps the schema from 0006/0015, so other clients can continue writing.
ALTER TABLE learning_path_word_progress RENAME TO word_progress_before_0018;
DROP INDEX word_progress_due;
DROP INDEX word_progress_deck;
DROP TRIGGER move_card_progress;

CREATE TABLE learning_path_word_progress (
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL,
  term TEXT NOT NULL,
  correct INTEGER NOT NULL CHECK (correct IN (0, 1)),
  due_at INTEGER NOT NULL,
  stage INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 1,
  successes INTEGER NOT NULL DEFAULT 0,
  deck_id TEXT REFERENCES decks(id) ON DELETE CASCADE,
  PRIMARY KEY (learner_id, course_id, term)
);

INSERT INTO learning_path_word_progress
  (learner_id, course_id, term, correct, due_at, stage, attempts, successes, deck_id)
SELECT learner_id, course_id, term, correct, due_at, stage, attempts, successes, deck_id
FROM word_progress_before_0018
WHERE deck_id IS NOT NULL OR course_id NOT GLOB 'oxford:[abc][12]:*';

-- Keep the strongest achieved stage and the earliest scheduled review.
-- An earlier date on a duplicate must not lower the learner's progress.
INSERT INTO learning_path_word_progress AS saved
  (learner_id, course_id, term, correct, due_at, stage, attempts, successes)
SELECT p.learner_id, COALESCE(m.level, substr(p.course_id, 8, 2)),
  CASE WHEN p.term = 'apologize' THEN 'apologise'
    WHEN p.term = 'inquiry' THEN 'enquiry'
    WHEN p.term IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
      'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november',
      'december', 't-shirt') THEN upper(substr(p.term, 1, 1)) || substr(p.term, 2) ELSE p.term END,
  p.correct, p.due_at, p.stage, p.attempts, p.successes
FROM word_progress_before_0018 p
LEFT JOIN course_level_0018 m ON m.term = p.term
WHERE p.deck_id IS NULL AND p.course_id GLOB 'oxford:[abc][12]:*'
ON CONFLICT (learner_id, course_id, term) DO UPDATE SET
  attempts = saved.attempts + excluded.attempts,
  successes = saved.successes + excluded.successes,
  correct = MAX(saved.correct, excluded.correct),
  stage = MAX(saved.stage, excluded.stage),
  due_at = MIN(saved.due_at, excluded.due_at);

-- Abort the transaction if any learner's history or nearest date changed.
CREATE TABLE check_word_history_0018 (ok INTEGER NOT NULL CHECK (ok = 1));
INSERT INTO check_word_history_0018
SELECT NOT EXISTS (
  SELECT learner_id, SUM(attempts), SUM(successes), MIN(due_at), MAX(stage)
  FROM word_progress_before_0018 GROUP BY learner_id
  EXCEPT
  SELECT learner_id, SUM(attempts), SUM(successes), MIN(due_at), MAX(stage)
  FROM learning_path_word_progress GROUP BY learner_id
);
DROP TABLE check_word_history_0018;
DROP TABLE course_level_0018;

-- Reconnect the indexes and the deck reorder trigger from 0015 to the
-- active schedule. The original schedule remains unchanged on deck edits.
CREATE INDEX word_progress_due ON learning_path_word_progress(learner_id, due_at, course_id, term);
CREATE INDEX word_progress_deck ON learning_path_word_progress(deck_id, learner_id, due_at)
  WHERE deck_id IS NOT NULL;

CREATE TRIGGER move_card_progress AFTER UPDATE OF cards_json ON decks
WHEN OLD.cards_json <> NEW.cards_json
  AND EXISTS (SELECT 1 FROM learning_path_word_progress WHERE deck_id = OLD.id)
BEGIN
  UPDATE learning_path_word_progress
  SET term = CASE WHEN moved.new_key IS NULL THEN 'drop:' || term ELSE 'move:' || moved.new_key END
  FROM (
    SELECT before_card.key AS old_key, after_card.key AS new_key
    FROM (SELECT key, value, row_number() OVER (PARTITION BY value ORDER BY key) AS occurrence
          FROM json_each(OLD.cards_json)) before_card
    LEFT JOIN (SELECT key, value, row_number() OVER (PARTITION BY value ORDER BY key) AS occurrence
          FROM json_each(NEW.cards_json)) after_card
      ON before_card.value = after_card.value AND before_card.occurrence = after_card.occurrence
    WHERE before_card.key IS NOT after_card.key
  ) moved
  WHERE deck_id = OLD.id AND term = CAST(moved.old_key AS TEXT);
  DELETE FROM learning_path_word_progress WHERE deck_id = OLD.id AND term LIKE 'drop:%';
  UPDATE learning_path_word_progress SET term = substr(term, 6) WHERE deck_id = OLD.id AND term LIKE 'move:%';
END;
