-- ============================================================================
-- content/sql/medium_rare.sql -- GENERATED, don't edit by hand.
-- Made by content/build.mjs from content/medium_rare.csv, the master copy of Medium
-- Rare's questions. To change a question, change the spreadsheet and rebuild.
--
-- Replaces EVERY Medium Rare question with the spreadsheet's 20 live ones
-- (difficulty 1: 7, 2: 8, 3: 5), inside a transaction. Creates the table if
-- needed. Safe to re-run. Touches nothing else.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS medium_rare_questions (
    id             SERIAL PRIMARY KEY,
    difficulty     INT  NOT NULL,
    topic          TEXT NOT NULL,
    question       TEXT NOT NULL UNIQUE,
    right_answers  TEXT[] NOT NULL,
    wrong_answers  TEXT[] NOT NULL
);

DELETE FROM medium_rare_questions;

INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (1, 'Geography', 'Name a country that borders Germany.', ARRAY['France', 'Austria', 'Poland', 'Denmark', 'Luxembourg'], ARRAY['Hungary', 'Italy', 'Sweden']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (1, 'Movies & TV', 'Name one of the six stars of Friends.', ARRAY['Jennifer Aniston', 'Courteney Cox', 'Lisa Kudrow', 'Matt LeBlanc', 'David Schwimmer'], ARRAY['Debra Messing', 'Jason Alexander', 'Zooey Deschanel']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (1, 'Food & Drink', 'Name a citrus fruit.', ARRAY['Lemon', 'Lime', 'Grapefruit', 'Tangerine', 'Kumquat'], ARRAY['Pomegranate', 'Kiwi', 'Papaya']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (1, 'Geography', 'Name a U.S. state that borders Canada.', ARRAY['Montana', 'Maine', 'Minnesota', 'Idaho', 'Vermont'], ARRAY['Oregon', 'Wyoming', 'Massachusetts']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (1, 'Movies & TV', 'Name a Pixar feature film.', ARRAY['Up', 'WALL-E', 'Coco', 'Ratatouille', 'Luca'], ARRAY['Shrek', 'Frozen', 'Despicable Me']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (1, 'Animals', 'Name an animal that''s a marsupial.', ARRAY['Kangaroo', 'Koala', 'Wombat', 'Opossum', 'Tasmanian devil'], ARRAY['Platypus', 'Sloth', 'Armadillo']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (1, 'Games', 'Name a piece in the game of chess.', ARRAY['Queen', 'Bishop', 'Knight', 'Rook', 'Pawn'], ARRAY['Jack', 'Checker', 'Joker']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'Music', 'Name a Gorillaz studio album.', ARRAY['Demon Days', 'Plastic Beach', 'Humanz', 'The Now Now', 'Cracker Island'], ARRAY['Parklife', 'Think Tank', 'Everyday Robots']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'US History', 'Name a state that was one of the original 13 colonies.', ARRAY['Virginia', 'Georgia', 'Delaware', 'Connecticut', 'New Hampshire'], ARRAY['Vermont', 'Maine', 'Florida']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'Science', 'Name a noble gas.', ARRAY['Helium', 'Neon', 'Argon', 'Krypton', 'Xenon'], ARRAY['Nitrogen', 'Hydrogen', 'Chlorine']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'Literature', 'Name a novel by Jane Austen.', ARRAY['Emma', 'Persuasion', 'Mansfield Park', 'Northanger Abbey', 'Sense and Sensibility'], ARRAY['Jane Eyre', 'Middlemarch', 'Wuthering Heights']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'Geography', 'Name a country the equator passes through.', ARRAY['Ecuador', 'Brazil', 'Kenya', 'Indonesia', 'Gabon'], ARRAY['Venezuela', 'Nigeria', 'Ethiopia']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'Music', 'Name a studio album by the Beatles.', ARRAY['Abbey Road', 'Revolver', 'Rubber Soul', 'Help!', 'Let It Be'], ARRAY['Pet Sounds', 'Tommy', 'Exile on Main St.']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'Movies & TV', 'Name an actor who played James Bond in the official films.', ARRAY['Sean Connery', 'George Lazenby', 'Timothy Dalton', 'Pierce Brosnan', 'Daniel Craig'], ARRAY['Cary Grant', 'Richard Burton', 'Patrick McGoohan']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (2, 'US History', 'Name a signer of the Declaration of Independence.', ARRAY['Thomas Jefferson', 'John Adams', 'Benjamin Franklin', 'John Hancock', 'Samuel Adams'], ARRAY['George Washington', 'Alexander Hamilton', 'James Madison']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (3, 'Music', 'Name a member of the K-pop group ILLIT.', ARRAY['Yunah', 'Minju', 'Moka', 'Wonhee', 'Iroha'], ARRAY['Wonyoung', 'Hanni', 'Karina']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (3, 'Sports', 'Name a sport at the first modern Olympics in 1896.', ARRAY['Fencing', 'Cycling', 'Tennis', 'Wrestling', 'Weightlifting'], ARRAY['Basketball', 'Boxing', 'Soccer']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (3, 'World History', 'Name a wife of Henry VIII.', ARRAY['Anne Boleyn', 'Jane Seymour', 'Anne of Cleves', 'Catherine Howard', 'Catherine Parr'], ARRAY['Mary Tudor', 'Elizabeth Woodville', 'Margaret Beaufort']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (3, 'Science', 'Name an element named after a scientist.', ARRAY['Einsteinium', 'Curium', 'Fermium', 'Nobelium', 'Mendelevium'], ARRAY['Polonium', 'Americium', 'Promethium']);
INSERT INTO medium_rare_questions (difficulty, topic, question, right_answers, wrong_answers) VALUES (3, 'Geography', 'Name a country with a coast on the Caspian Sea.', ARRAY['Russia', 'Kazakhstan', 'Turkmenistan', 'Iran', 'Azerbaijan'], ARRAY['Georgia', 'Armenia', 'Uzbekistan']);

COMMIT;

-- Check: should return 20.
SELECT COUNT(*) FROM medium_rare_questions;
