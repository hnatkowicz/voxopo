-- ============================================================================
-- content/sql/college_athletics.sql -- GENERATED, don't edit by hand.
-- Made by content/build.mjs from content/college_athletics.csv, the master copy of the
-- Thinking Pants category COLLEGE_ATHLETICS. To change a question, change the
-- spreadsheet and rebuild.
--
-- Replaces the WHOLE category with the spreadsheet's 200 live questions
-- (100: 50, 200: 50, 300: 50, 400: 50), inside a transaction. Safe to re-run.
-- ============================================================================

-- The facts column (shown on the TV after the answer) is added the first
-- time any category file runs; after that this line does nothing.
ALTER TABLE questions ADD COLUMN IF NOT EXISTS facts TEXT;

BEGIN;

DELETE FROM questions WHERE game_mode = 'TRIVI_YEAH_II' AND category = 'COLLEGE_ATHLETICS';


-- 100 points
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The NCAA basketball tournament every spring is better known by what nickname?', NULL,
        'March Madness', ARRAY['April Showdown', 'Hoop Dreams', 'Spring Fever', 'Bracket Bash', 'Court Week', 'The Hardwood Classic'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In the NCAA basketball tournament, what is the last weekend, when only the national semifinalists remain, called?', NULL,
        'The Final Four', ARRAY['The Elite Eight', 'The Sweet Sixteen', 'The Frozen Four', 'The Fab Four', 'The Last Dance', 'The Big Four'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In the NCAA tournament, a low seed that makes a surprise run is nicknamed after which fairy-tale character?', NULL,
        'Cinderella', ARRAY['Snow White', 'Rapunzel', 'Goldilocks', 'Pinocchio', 'Little Red Riding Hood', 'Sleeping Beauty'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'After winning the NCAA basketball title, players traditionally climb a ladder and cut down what?', NULL,
        'The nets', ARRAY['The banners', 'The rims', 'The scoreboard ribbons', 'The bracket poster', 'The team flag', 'The curtains'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which college bowl game, first played in 1902, is nicknamed "The Granddaddy of Them All"?', NULL,
        'The Rose Bowl', ARRAY['The Orange Bowl', 'The Sugar Bowl', 'The Cotton Bowl', 'The Fiesta Bowl', 'The Sun Bowl', 'The Gator Bowl'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The Sugar Bowl is traditionally played in which city?', NULL,
        'New Orleans', ARRAY['Miami', 'Atlanta', 'Houston', 'Baton Rouge', 'Memphis', 'Tampa'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The bronze Heisman Trophy statue shows a player doing what?', NULL,
        'Stiff-arming a defender', ARRAY['Throwing a pass', 'Kicking a field goal', 'Spiking the ball', 'Catching a pass', 'Diving into the end zone', 'Raising his helmet'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which coach won seven national football titles, six of them at Alabama, before retiring in 2024?', NULL,
        'Nick Saban', ARRAY['Bear Bryant', 'Urban Meyer', 'Kirby Smart', 'Dabo Swinney', 'Jimbo Fisher', 'Les Miles'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which legendary Alabama football coach was famous for his houndstooth hat?', NULL,
        'Bear Bryant', ARRAY['Nick Saban', 'Woody Hayes', 'Knute Rockne', 'Bobby Bowden', 'Vince Lombardi', 'Darrell Royal'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'John Wooden won 10 NCAA basketball titles coaching which school?', NULL,
        'UCLA', ARRAY['USC', 'Kentucky', 'Indiana', 'Kansas', 'Duke', 'Purdue'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The 1993 movie "Rudy" tells the true story of a walk-on who dreamed of playing football for which school?', NULL,
        'Notre Dame', ARRAY['Michigan', 'USC', 'Boston College', 'Penn State', 'Ohio State', 'Navy'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 2024, which Hawkeyes star passed Pete Maravich to become the top scorer in NCAA Division I basketball history?', NULL,
        'Caitlin Clark', ARRAY['Paige Bueckers', 'Angel Reese', 'Sabrina Ionescu', 'Kelsey Plum', 'Breanna Stewart', 'A''ja Wilson'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'As a college freshman, which future NBA legend hit the winning shot in the 1982 NCAA title game?', NULL,
        'Michael Jordan', ARRAY['James Worthy', 'Patrick Ewing', 'Magic Johnson', 'Isiah Thomas', 'Hakeem Olajuwon', 'Sam Perkins'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which 1972 federal law opened the door for women''s college sports by banning sex discrimination at schools?', NULL,
        'Title IX', ARRAY['Title VII', 'The Equal Pay Act', 'The Equal Rights Amendment', 'The Civil Rights Act', 'The Amateur Sports Act', 'Title VI'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Gatorade was invented in 1965 to help the football team at which university?', NULL,
        'Florida', ARRAY['Georgia', 'Florida State', 'Miami', 'LSU', 'Auburn', 'Alabama'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'What is the nickname of the University of Alabama''s sports teams?', NULL,
        'Crimson Tide', ARRAY['Crimson', 'Red Raiders', 'Razorbacks', 'Volunteers', 'Red Storm', 'Big Red'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'What are Duke University''s sports teams called?', NULL,
        'Blue Devils', ARRAY['Tar Heels', 'Demon Deacons', 'Wolfpack', 'Blue Jays', 'Hurricanes', 'Cavaliers'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'What are UNC''s sports teams called?', NULL,
        'Tar Heels', ARRAY['Blue Devils', 'Wolfpack', 'Demon Deacons', 'Gamecocks', 'Mountaineers', 'Cavaliers'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'What are USC''s sports teams called?', NULL,
        'Trojans', ARRAY['Spartans', 'Bruins', 'Titans', 'Gladiators', 'Warriors', 'Centurions'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which university plays football in a stadium nicknamed "The Big House"?', NULL,
        'Michigan', ARRAY['Ohio State', 'Penn State', 'Michigan State', 'Notre Dame', 'Tennessee', 'Texas A&M'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Fans of which university flash the "Hook ''em Horns" hand sign?', NULL,
        'Texas', ARRAY['Texas A&M', 'Oklahoma', 'Oklahoma State', 'Texas Tech', 'Colorado', 'Arkansas'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which school''s football field is famous for its blue artificial turf?', NULL,
        'Boise State', ARRAY['Kentucky', 'Duke', 'BYU', 'Air Force', 'Memphis', 'Kansas'], 100, 'Fans call it "Smurf Turf." It went in in 1986, the first non-green field in college football.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which ESPN Saturday show travels to a different college campus each week of the football season?', NULL,
        'College GameDay', ARRAY['SportsCenter', 'First Take', 'Inside the NFL', 'Campus Kickoff', 'Saturday Showdown', 'Gridiron Live'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In college sports, what is a "walk-on"?', NULL,
        'A player who joins without an athletic scholarship', ARRAY['A freshman who sits out a year to keep eligibility', 'A transfer from another school', 'A player who only plays home games', 'A team''s student manager', 'A senior playing a fifth year', 'A backup who only plays on special teams'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Unlike the pros, college baseball players hit with bats made of what?', NULL,
        'Metal', ARRAY['Maple', 'Ash', 'Bamboo', 'Hickory', 'Birch', 'Plastic'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which future NBA legend was a three-time college champion under the name Lew Alcindor?', NULL,
        'Kareem Abdul-Jabbar', ARRAY['Bill Walton', 'Wilt Chamberlain', 'Bill Russell', 'Hakeem Olajuwon', 'Moses Malone', 'Artis Gilmore'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which university''s teams are the Hoosiers?', NULL,
        'Indiana', ARRAY['Purdue', 'Iowa', 'Illinois', 'Kentucky', 'Indiana State', 'Ohio'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'What are the U.S. Naval Academy''s sports teams called?', NULL,
        'Midshipmen', ARRAY['Sailors', 'Admirals', 'Mariners', 'Black Knights', 'Seahawks', 'Commodores'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The Commander-in-Chief''s Trophy is fought for by Army, Navy and which other service academy?', NULL,
        'Air Force', ARRAY['Coast Guard', 'Merchant Marine', 'The Citadel', 'VMI', 'Marine Corps', 'Space Force'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Before the College Football Playoff, what did "BCS" stand for?', NULL,
        'Bowl Championship Series', ARRAY['Bowl Coalition System', 'Best College Standings', 'Bowl Computer Standings', 'Big Conference Schedule', 'Bowl Champions Selection', 'Ballot of College Sportswriters'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Predicting the winner of every game in the NCAA basketball tournament means filling out a what?', NULL,
        'A bracket', ARRAY['A ballot', 'A scorecard', 'A roster', 'A playbook', 'A lineup card', 'A box score'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'The Army–Navy football game is traditionally played in which month?', NULL,
        'December', ARRAY['November', 'January', 'October', 'September', 'February', 'March'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which school''s teams are the Fighting Illini?', NULL,
        'Illinois', ARRAY['Indiana', 'Iowa', 'Idaho', 'Ohio', 'Oregon', 'Nebraska'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'When fans pour onto the court after a big upset win, what are they said to do?', NULL,
        'Storm the court', ARRAY['Pack the house', 'Raise the roof', 'Paint the town', 'Take a knee', 'Ring the bell', 'Clear the bench'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What are the University of Washington''s teams in Seattle called?', NULL,
        'Huskies', ARRAY['Cougars', 'Ducks', 'Beavers', 'Trojans', 'Wolverines', 'Cardinal'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which New Year''s bowl game, played near Miami, is named after a fruit?', NULL,
        'The Orange Bowl', ARRAY['The Citrus Bowl', 'The Peach Bowl', 'The Sugar Bowl', 'The Cotton Bowl', 'The Fiesta Bowl', 'The Gator Bowl'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'The Peach Bowl is played in which city?', NULL,
        'Atlanta', ARRAY['Savannah', 'Charlotte', 'Nashville', 'Birmingham', 'Orlando', 'Memphis'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'At the Duke''s Mayo Bowl, what gets dumped on the winning coach?', NULL,
        'Mayonnaise', ARRAY['Ketchup', 'Mustard', 'Ranch dressing', 'Sweet tea', 'Barbecue sauce', 'Pickle juice'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In college basketball, what is a "one-and-done" player?', NULL,
        'A star who plays one college season before turning pro', ARRAY['A player who transfers after one year', 'A walk-on who plays one game', 'A player suspended after one foul', 'A senior in his final season', 'A player who scores in only one game', 'A coach fired after one season'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In college sports, what does "SEC" stand for?', NULL,
        'Southeastern Conference', ARRAY['Southern Elite Conference', 'South Eastern Collegiate', 'Southern Empire Conference', 'Sports Entertainment Conference', 'Southeast Collegiate Circuit', 'Southern Eastern Coalition'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In which 1998 Adam Sandler comedy does Bobby Boucher become a fearsome college linebacker?', NULL,
        'The Waterboy', ARRAY['The Longest Yard', 'Happy Gilmore', 'Big Daddy', 'Billy Madison', 'The Wedding Singer', 'Little Nicky'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What are Florida State''s teams called?', NULL,
        'Seminoles', ARRAY['Hurricanes', 'Gators', 'Bulldogs', 'Tigers', 'Gamecocks', 'Volunteers'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What are Nebraska''s teams called?', NULL,
        'Cornhuskers', ARRAY['Jayhawks', 'Hawkeyes', 'Wildcats', 'Badgers', 'Buffaloes', 'Cowboys'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What is it called when fans cook out and party from the backs of their cars before a game?', NULL,
        'Tailgating', ARRAY['Bumpering', 'Hatchbacking', 'Lot-hopping', 'Truck-sitting', 'Trunk-or-treating', 'Curbing'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which NBA superstar skipped college, going straight from high school to be the No. 1 pick in 2003?', NULL,
        'LeBron James', ARRAY['Kevin Durant', 'Dwyane Wade', 'Carmelo Anthony', 'Stephen Curry', 'Chris Paul', 'Tim Duncan'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What do you call a school''s official rally tune, like Notre Dame''s "Victory March"?', NULL,
        'A fight song', ARRAY['An alma mater', 'An anthem', 'A cadence', 'A war cry', 'A march-out', 'A chant'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In the NCAA basketball tournament, what seed number do the four top-ranked teams get?', NULL,
        '1', ARRAY['16', '4', '10', '64', '68', '0'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In the NCAA basketball tournament, what is the round with 16 teams left called?', NULL,
        'The Sweet Sixteen', ARRAY['The Elite Eight', 'The Final Sixteen', 'The Super Sixteen', 'The Big Sixteen', 'The Sixteen Strong', 'The Round Robin'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'The NCAA basketball tournament field is revealed on TV on which day?', NULL,
        'Selection Sunday', ARRAY['Bracket Monday', 'Seeding Saturday', 'Super Sunday', 'Draft Day', 'Tip-Off Tuesday', 'Madness Monday'], 100, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Normally, how many seasons can a college athlete compete?', NULL,
        'Four', ARRAY['Three', 'Five', 'Six', 'Two', 'Seven', 'Eight'], 100, NULL);

-- 200 points
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In which city is the Heisman Trophy traditionally presented each December?', NULL,
        'New York City', ARRAY['Chicago', 'Los Angeles', 'Atlanta', 'Dallas', 'Las Vegas', 'South Bend'], 200, 'The trophy is named for John Heisman, whose Georgia Tech team beat Cumberland 222-0 in 1916.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        '"Coach K," who won five national titles at Duke before retiring in 2022, is which coach?', NULL,
        'Mike Krzyzewski', ARRAY['Roy Williams', 'Dean Smith', 'Bob Knight', 'John Calipari', 'Jim Calhoun', 'Tom Izzo'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which movie star was a defensive lineman on the University of Miami''s 1991 national championship football team?', NULL,
        'Dwayne Johnson', ARRAY['Vin Diesel', 'John Cena', 'Terry Crews', 'Jason Momoa', 'Dave Bautista', 'Mark Wahlberg'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Magic Johnson''s team beat which future NBA rival in the 1979 NCAA title game?', NULL,
        'Larry Bird', ARRAY['Isiah Thomas', 'Kevin McHale', 'Julius Erving', 'Michael Jordan', 'James Worthy', 'Moses Malone'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which Auburn running back won the 1985 Heisman Trophy and later became a Major League Baseball All-Star?', NULL,
        'Bo Jackson', ARRAY['Deion Sanders', 'Herschel Walker', 'Brian Jordan', 'Barry Sanders', 'Tony Dorsett', 'Eric Dickerson'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which quarterback became the first sophomore to win the Heisman Trophy, in 2007?', NULL,
        'Tim Tebow', ARRAY['Johnny Manziel', 'Sam Bradford', 'Cam Newton', 'Jameis Winston', 'Matt Leinart', 'Darren McFadden'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 2012, which quarterback became the first freshman to win the Heisman?', NULL,
        'Johnny Manziel', ARRAY['Jameis Winston', 'Tim Tebow', 'Kyler Murray', 'Robert Griffin III', 'Marcus Mariota', 'Baker Mayfield'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Lamar Jackson won the 2016 Heisman Trophy playing for which school?', NULL,
        'Louisville', ARRAY['Kentucky', 'Clemson', 'Florida State', 'Cincinnati', 'Virginia Tech', 'Miami'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The Heisman Trophy is named after John Heisman, who was what?', NULL,
        'A college football coach', ARRAY['A Yale running back', 'A New York sportswriter', 'A team doctor', 'The first NFL commissioner', 'A stadium architect', 'A radio announcer'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Pat Summitt won eight national titles coaching women''s basketball at which school?', NULL,
        'Tennessee', ARRAY['UConn', 'Stanford', 'Baylor', 'Louisiana Tech', 'Notre Dame', 'South Carolina'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which coach built UConn''s women''s basketball program into a dynasty?', NULL,
        'Geno Auriemma', ARRAY['Pat Summitt', 'Tara VanDerveer', 'Kim Mulkey', 'Dawn Staley', 'Muffet McGraw', 'Jim Calhoun'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which fiery coach famously threw a chair across the court during a 1985 game?', NULL,
        'Bob Knight', ARRAY['Bobby Bowden', 'Jim Valvano', 'John Thompson', 'Rick Pitino', 'John Calipari', 'Lefty Driesell'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which longtime ESPN analyst became famous for putting on a mascot''s head to make his game pick?', NULL,
        'Lee Corso', ARRAY['Chris Fowler', 'Desmond Howard', 'Pat McAfee', 'Rece Davis', 'Brent Musburger', 'Lou Holtz'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Doug Flutie''s famous 1984 Hail Mary pass, which beat Miami, was thrown for which school?', NULL,
        'Boston College', ARRAY['Boston University', 'Notre Dame', 'Syracuse', 'Penn State', 'Holy Cross', 'Navy'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The oldest intercollegiate sporting event in the US, first held in 1852, is a race between Harvard and Yale in which sport?', NULL,
        'Rowing', ARRAY['Sailing', 'Swimming', 'Track', 'Cycling', 'Horse racing', 'Cross-country running'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'College hockey''s national semifinals and championship game are nicknamed what?', NULL,
        'The Frozen Four', ARRAY['The Ice Bowl', 'The Cold Cup', 'The Final Faceoff', 'The Puck Bowl', 'The Winter Classic', 'The Big Freeze'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Baseball''s College World Series has been played since 1950 in which city?', NULL,
        'Omaha', ARRAY['Williamsport', 'Oklahoma City', 'Kansas City', 'Wichita', 'Des Moines', 'Cooperstown'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The 1980 "Miracle on Ice" US Olympic hockey team was made up mostly of whom?', NULL,
        'College players', ARRAY['NHL stars', 'Minor-league pros', 'Military servicemen', 'High school players', 'Retired pros', 'Canadian-born players'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Uga, a live bulldog, is the mascot of which university?', NULL,
        'Georgia', ARRAY['Mississippi State', 'Yale', 'Georgetown', 'Butler', 'Fresno State', 'Gonzaga'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which school''s mascot is Bucky Badger?', NULL,
        'Wisconsin', ARRAY['Minnesota', 'Iowa', 'Michigan State', 'Nebraska', 'Northwestern', 'Illinois'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Stanford''s teams are the Cardinal, named for a color. What is the band''s famous unofficial mascot?', NULL,
        'A tree', ARRAY['A cardinal bird', 'A grizzly bear', 'A gold prospector', 'A sea lion', 'A covered wagon', 'A redcoat soldier'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Fans of which school "call the Hogs" with "Woo Pig Sooie"?', NULL,
        'Arkansas', ARRAY['Oklahoma', 'Missouri', 'Iowa State', 'Tennessee', 'Ole Miss', 'Texas Tech'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which school''s students stand through the whole football game as "the 12th Man"?', NULL,
        'Texas A&M', ARRAY['Texas', 'LSU', 'Oklahoma', 'Auburn', 'Clemson', 'Penn State'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which bluegrass song do Volunteers fans in Knoxville sing as their unofficial fight song?', NULL,
        'Rocky Top', ARRAY['Tennessee Waltz', 'Take Me Home, Country Roads', 'Sweet Home Alabama', 'Wagon Wheel', 'Friends in Low Places', 'Copperhead Road'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which university''s football home is nicknamed "Happy Valley"?', NULL,
        'Penn State', ARRAY['Michigan State', 'Pittsburgh', 'West Virginia', 'Ohio State', 'Virginia Tech', 'Syracuse'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Ohio State''s "Buckeyes" are named after what?', NULL,
        'The nut of a local tree', ARRAY['A breed of deer', 'A frontier fort', 'A river in Ohio', 'A pioneer''s nickname', 'A type of corn', 'A Civil War regiment'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which in-state football rivalry is called the Iron Bowl?', NULL,
        'Alabama vs. Auburn', ARRAY['Georgia vs. Georgia Tech', 'Ole Miss vs. Mississippi State', 'Tennessee vs. Vanderbilt', 'Florida vs. Florida State', 'Pitt vs. Penn State', 'Clemson vs. South Carolina'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Football''s "Egg Bowl" is the rivalry between Mississippi State and which school?', NULL,
        'Ole Miss', ARRAY['Southern Miss', 'Alabama', 'LSU', 'Jackson State', 'Memphis', 'Tulane'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which future president played George Gipp ("win one for the Gipper") in the 1940 film "Knute Rockne, All American"?', NULL,
        'Ronald Reagan', ARRAY['Gerald Ford', 'John F. Kennedy', 'Dwight Eisenhower', 'Richard Nixon', 'Lyndon Johnson', 'Harry Truman'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Oregon''s Duck mascot is based on which cartoon character, thanks to a handshake deal with Walt Disney?', NULL,
        'Donald Duck', ARRAY['Daffy Duck', 'Daisy Duck', 'Scrooge McDuck', 'Darkwing Duck', 'Howard the Duck', 'Launchpad McQuack'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'College football''s oldest bowl game is played every New Year''s in which California city?', NULL,
        'Pasadena', ARRAY['Los Angeles', 'San Diego', 'Anaheim', 'Palo Alto', 'Santa Monica', 'Long Beach'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What does "NCAA" stand for?', NULL,
        'National Collegiate Athletic Association', ARRAY['National College Athletics Alliance', 'North American Collegiate Athletic Association', 'National Council of Amateur Athletics', 'National Collegiate Athletes Association', 'National Conference of American Athletics', 'National College Athletic Agency'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which Big Ten school''s teams are the Spartans?', NULL,
        'Michigan State', ARRAY['Penn State', 'Ohio State', 'Iowa State', 'Northwestern', 'Purdue', 'Rutgers'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which future NBA MVP led tiny Davidson on a run to the 2008 Elite Eight?', NULL,
        'Stephen Curry', ARRAY['Kevin Durant', 'Kemba Walker', 'Steve Nash', 'Damian Lillard', 'Ja Morant', 'Trae Young'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which freshman led his team to the 2003 NCAA title before a long NBA career with the Nuggets and Knicks?', NULL,
        'Carmelo Anthony', ARRAY['LeBron James', 'Dwyane Wade', 'Chris Bosh', 'Kevin Garnett', 'Amar''e Stoudemire', 'Kemba Walker'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which star, nicknamed "Bayou Barbie," flashed John Cena''s "You can''t see me" gesture while winning the 2023 women''s title?', NULL,
        'Angel Reese', ARRAY['Paige Bueckers', 'A''ja Wilson', 'Aliyah Boston', 'Breanna Stewart', 'Cameron Brink', 'JuJu Watkins'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which coach won women''s NCAA titles with South Carolina in 2017, 2022 and 2024?', NULL,
        'Dawn Staley', ARRAY['Kim Mulkey', 'Muffet McGraw', 'Vivian Stringer', 'Sylvia Hatchell', 'Pat Summitt', 'Lisa Bluder'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In college sports, what is a "redshirt" year?', NULL,
        'A year a player practices but sits out games, saving a season of eligibility', ARRAY['A player''s final season', 'A year as team captain', 'A season on probation after a rules violation', 'A first year with a full scholarship', 'An all-conference season', 'A year spent playing two sports'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Since 2021, college athletes can be paid for their "NIL." What does NIL stand for?', NULL,
        'Name, image and likeness', ARRAY['National incentive licensing', 'Name, insignia and logo', 'Net income limit', 'Non-institutional licensing', 'National Invitational League', 'Notice of intent to leave'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which quarterback won the 2019 Heisman after throwing 60 touchdown passes, then went first in the NFL draft?', NULL,
        'Joe Burrow', ARRAY['Justin Fields', 'Trevor Lawrence', 'Kyler Murray', 'Jalen Hurts', 'Tua Tagovailoa', 'Patrick Mahomes'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which quarterback won the 2017 Heisman and famously planted his team''s flag at midfield after a win at Ohio State?', NULL,
        'Baker Mayfield', ARRAY['Kyler Murray', 'Sam Bradford', 'Jalen Hurts', 'Johnny Manziel', 'Lamar Jackson', 'Josh Allen'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which coach won the national title with his alma mater in January 2024, then left to coach the Los Angeles Chargers?', NULL,
        'Jim Harbaugh', ARRAY['John Harbaugh', 'Kirby Smart', 'Dabo Swinney', 'Ryan Day', 'Lincoln Riley', 'Pete Carroll'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What nickname do fans give the giant mural of Christ that looks out over a famous Catholic university''s football stadium?', NULL,
        'Touchdown Jesus', ARRAY['Field Goal Jesus', 'Hail Mary Jesus', 'Goal Line Jesus', 'Victory Jesus', 'First Down Moses', 'The Golden Christ'], 200, 'Its real name is "The Word of Life," a 134-foot mosaic on the library wall.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'At which school''s football games does the crowd turn and wave to children in the hospital next door after the first quarter?', NULL,
        'Iowa', ARRAY['Iowa State', 'Nebraska', 'Wisconsin', 'Minnesota', 'Ohio State', 'Purdue'], 200, 'The Wave began in 2017 after a fan''s Facebook post; the hospital''s top floor overlooks the stadium.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which Georgetown center, a 1984 national champion, later starred for the New York Knicks?', NULL,
        'Patrick Ewing', ARRAY['Alonzo Mourning', 'Dikembe Mutombo', 'Hakeem Olajuwon', 'David Robinson', 'Bill Russell', 'Allen Iverson'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which school did Shaquille O''Neal play college basketball for?', NULL,
        'LSU', ARRAY['Kentucky', 'Florida', 'Georgia Tech', 'Arizona', 'Kansas', 'Texas'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'How many teams make the men''s NCAA basketball tournament field?', NULL,
        '68', ARRAY['64', '65', '72', '48', '96', '32'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which 98-year-old team chaplain became a celebrity during Loyola Chicago''s 2018 Final Four run?', NULL,
        'Sister Jean', ARRAY['Sister Mary Joseph', 'Father Bob', 'Sister Agnes', 'Brother Tom', 'Sister Rose', 'Mother Angelica'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Bill, the U.S. Naval Academy''s mascot, is what kind of animal?', NULL,
        'A goat', ARRAY['A mule', 'A ram', 'A bulldog', 'An eagle', 'A falcon', 'A dolphin'], 200, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which 2006 film tells how Marshall University rebuilt its football team after a 1970 plane crash?', NULL,
        'We Are Marshall', ARRAY['Remember the Titans', 'Rudy', 'The Express', 'Friday Night Lights', 'Invincible', 'Facing the Giants'], 200, NULL);

-- 300 points
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The Boat Race, rowed every spring between Oxford and Cambridge, takes place on which river?', NULL,
        'The Thames', ARRAY['The Cam', 'The Severn', 'The Avon', 'The Trent', 'The Mersey', 'The Cherwell'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which UC campus''s teams are famously called the Banana Slugs?', NULL,
        'UC Santa Cruz', ARRAY['UC Irvine', 'UC Davis', 'UC San Diego', 'UC Santa Barbara', 'UC Berkeley', 'UC Riverside'], 300, 'The banana slug is a bright yellow slug that lives in the redwood forests around the campus.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The Little Brown Jug, college football''s oldest rivalry trophy, goes to the winner of the Wolverines'' game against which team?', NULL,
        'Minnesota', ARRAY['Wisconsin', 'Iowa', 'Ohio State', 'Michigan State', 'Illinois', 'Northwestern'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The Old Oaken Bucket goes to the winner of which in-state football rivalry?', NULL,
        'Indiana vs. Purdue', ARRAY['Iowa vs. Iowa State', 'Kansas vs. Kansas State', 'Illinois vs. Northwestern', 'Michigan vs. Michigan State', 'Oregon vs. Oregon State', 'Ole Miss vs. Mississippi State'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which rivalry is played every October at the Cotton Bowl stadium in Dallas, during the state fair?', NULL,
        'Texas vs. Oklahoma', ARRAY['Texas vs. Texas A&M', 'Oklahoma vs. Oklahoma State', 'Baylor vs. TCU', 'Texas vs. Arkansas', 'SMU vs. TCU', 'Texas Tech vs. Baylor'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In the 2013 "Kick Six," Auburn beat Alabama when Chris Davis ran back what for a touchdown?', NULL,
        'A missed field goal', ARRAY['A blocked punt', 'An interception', 'A fumble', 'A kickoff', 'An onside kick', 'A blocked extra point'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which 1991 Heisman winner struck the Heisman pose in the end zone after a punt return, and later became a Super Bowl MVP?', NULL,
        'Desmond Howard', ARRAY['Charles Woodson', 'Tim Brown', 'Rocket Ismail', 'Deion Sanders', 'Ty Detmer', 'Eddie George'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 1997, who became the first mainly defensive player to win the Heisman Trophy?', NULL,
        'Charles Woodson', ARRAY['Peyton Manning', 'Ryan Leaf', 'Deion Sanders', 'Ndamukong Suh', 'Manti Te''o', 'Lawrence Taylor'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Who was the first player to win the Heisman Trophy twice?', NULL,
        'Archie Griffin', ARRAY['Tim Tebow', 'Herschel Walker', 'Tony Dorsett', 'Earl Campbell', 'Doak Walker', 'Glenn Davis'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which 1963 Heisman winner served in the Navy, including a tour in Vietnam, before becoming a Dallas Cowboys star?', NULL,
        'Roger Staubach', ARRAY['Joe Bellino', 'Pete Dawkins', 'Doc Blanchard', 'Joe Namath', 'Terry Bradshaw', 'Don Meredith'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which Duke player hit "The Shot," a turnaround buzzer-beater after a full-court pass, in the 1992 NCAA tournament?', NULL,
        'Christian Laettner', ARRAY['Bobby Hurley', 'J.J. Redick', 'Shane Battier', 'Jay Williams', 'Elton Brand', 'Danny Ferry'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Jim Valvano, famous for his "Don''t give up... don''t ever give up!" speech, coached which school to a stunning 1983 NCAA title?', NULL,
        'NC State', ARRAY['North Carolina', 'Villanova', 'Houston', 'Georgetown', 'Wake Forest', 'Louisville'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'After Lew Alcindor''s dominance, college basketball banned what from 1967 to 1976?', NULL,
        'The dunk', ARRAY['The hook shot', 'The zone defense', 'The bank shot', 'The jump ball', 'The full-court press', 'The fast break'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which redheaded center made 21 of 22 shots in the 1973 NCAA final and later became a famously offbeat TV analyst?', NULL,
        'Bill Walton', ARRAY['Dave Cowens', 'Bill Russell', 'Kevin McHale', 'Dan Issel', 'Tom Heinsohn', 'Bill Laimbeer'], 300, 'It came against Memphis State, and it gave UCLA its seventh straight national title.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 2018, which school became the first No. 16 seed to beat a No. 1 seed in the men''s NCAA tournament?', NULL,
        'UMBC', ARRAY['Fairleigh Dickinson', 'Saint Peter''s', 'Florida Gulf Coast', 'Norfolk State', 'George Mason', 'Lehigh'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'What song plays over the highlights after the NCAA men''s basketball championship game?', NULL,
        'One Shining Moment', ARRAY['We Are the Champions', 'Glory Days', 'Eye of the Tiger', 'Simply the Best', 'The Final Countdown', 'Hold On'], 300, 'David Barrett wrote it, and CBS first used it after the 1987 final.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 2024, which Stanford coach retired with what was then the most wins in college basketball history?', NULL,
        'Tara VanDerveer', ARRAY['Pat Summitt', 'Geno Auriemma', 'Kim Mulkey', 'C. Vivian Stringer', 'Muffet McGraw', 'Sylvia Hatchell'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Soccer star Mia Hamm won four NCAA titles at which school?', NULL,
        'North Carolina', ARRAY['Stanford', 'UCLA', 'Notre Dame', 'Florida State', 'Virginia', 'Santa Clara'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In Ohio State''s "Script Ohio," what does a sousaphone player get the honor of doing?', NULL,
        'Dotting the i', ARRAY['Leading the drumline', 'Carrying the flag', 'Twirling the baton', 'Playing the final solo', 'Ringing the victory bell', 'Crossing the t'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Ralphie, a live buffalo who charges across the field before home games, is the mascot of which university?', NULL,
        'Colorado', ARRAY['Wyoming', 'Montana', 'North Dakota State', 'Colorado State', 'Utah', 'Oklahoma State'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Oklahoma''s "Sooners" nickname refers to settlers who did what?', NULL,
        'Claimed land before the official start of the land run', ARRAY['Arrived sooner than the railroad', 'Struck oil first', 'Founded the university', 'Fought in the Civil War', 'Settled after the Dust Bowl', 'Arrived by covered wagon'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which Nebraska football coach won three national titles in the 1990s and then served in Congress?', NULL,
        'Tom Osborne', ARRAY['Bob Devaney', 'Barry Switzer', 'Lou Holtz', 'Bobby Bowden', 'Steve Spurrier', 'Frank Solich'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'What are Duke''s famously rowdy student basketball fans called?', NULL,
        'The Cameron Crazies', ARRAY['Krzyzewskiville', 'The Blue Crew', 'The Devil''s Den', 'The Sixth Man', 'The Zoo', 'The Gothic Guard'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which school''s football team runs onto the field to Metallica''s "Enter Sandman"?', NULL,
        'Virginia Tech', ARRAY['West Virginia', 'Clemson', 'Penn State', 'Iowa', 'Oregon', 'Miami'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Before home games, which school''s players rub "Howard''s Rock" and run down a hill into the stadium?', NULL,
        'Clemson', ARRAY['Georgia', 'Auburn', 'LSU', 'Tennessee', 'South Carolina', 'Virginia Tech'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'At Camp Randall Stadium, the whole crowd bounces before the fourth quarter to which 1992 song?', NULL,
        'Jump Around', ARRAY['Jump', 'Kernkraft 400', 'Seven Nation Army', 'Shout', 'Mr. Brightside', 'Rock and Roll Part 2'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In crew, what is the person called who steers the boat and calls the rhythm to the rowers?', NULL,
        'The coxswain', ARRAY['The stroke', 'The bowman', 'The skipper', 'The helmsman', 'The pacer', 'The oarmaster'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Nike co-founder and Oregon track coach Bill Bowerman made an early running-shoe sole using what kitchen appliance?', NULL,
        'A waffle iron', ARRAY['A toaster', 'A pressure cooker', 'A cookie press', 'A blender', 'A frying pan', 'A muffin tin'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In "The Play" (1982), California''s last-second kickoff return ended with a Cal player running over whom in the end zone?', NULL,
        'A trombone player in the band', ARRAY['The opposing coach', 'A cheerleader', 'The referee', 'The mascot', 'A TV cameraman', 'A fan who ran onto the field'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 1924, sportswriter Grantland Rice nicknamed a famous college backfield after what?', NULL,
        'The Four Horsemen', ARRAY['The Three Musketeers', 'The Seven Blocks of Granite', 'The Galloping Ghosts', 'The Iron Men', 'The Thundering Herd', 'The Four Kings'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which small Jesuit school in Spokane, Washington, became a perennial NCAA tournament power under coach Mark Few?', NULL,
        'Gonzaga', ARRAY['Gonzaga Prep', 'Seattle U', 'Saint Mary''s', 'Santa Clara', 'Portland', 'Butler'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which college gymnast became one of the highest-paid college athletes through social media deals after the 2021 rule change?', NULL,
        'Olivia Dunne', ARRAY['Simone Biles', 'Suni Lee', 'Katelyn Ohashi', 'Aly Raisman', 'Gabby Douglas', 'Jordan Chiles'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Ivy League schools, unlike most top programs, don''t give out what?', NULL,
        'Athletic scholarships', ARRAY['Varsity letters', 'Team captaincies', 'Conference titles', 'Home games', 'Coaching contracts', 'Game uniforms'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Patrick Mahomes played college football, and a season of baseball, at which school?', NULL,
        'Texas Tech', ARRAY['Texas A&M', 'TCU', 'Baylor', 'Houston', 'Oklahoma State', 'Kansas State'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Whose fight song begins "I''m a Ramblin'' Wreck"?', NULL,
        'Georgia Tech', ARRAY['Virginia Tech', 'Texas Tech', 'Louisiana Tech', 'Georgia', 'MIT', 'Purdue'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Since 2011, which round of the men''s NCAA tournament is played in Dayton, Ohio, before the round of 64?', NULL,
        'The First Four', ARRAY['The Opening Eight', 'The Play-In Pair', 'The Dayton Dozen', 'The Last Chance', 'The Sweet Sixteen', 'The Wild Card Round'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In 1985, which No. 8 seed shot nearly 79 percent in the title game to stun Georgetown?', NULL,
        'Villanova', ARRAY['Syracuse', 'St. John''s', 'Louisville', 'NC State', 'Providence', 'Memphis State'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Kyler Murray, the 2018 Heisman winner, was also a first-round draft pick in which other sport?', NULL,
        'Baseball', ARRAY['Basketball', 'Hockey', 'Soccer', 'Lacrosse', 'Track and field', 'Golf'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which coach won back-to-back college football national titles in the 2021 and 2022 seasons?', NULL,
        'Kirby Smart', ARRAY['Dabo Swinney', 'Ryan Day', 'Lincoln Riley', 'Jimbo Fisher', 'Brian Kelly', 'Mike Leach'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'At the end of the Pop-Tarts Bowl, what happens to the giant Pop-Tart mascot?', NULL,
        'It''s lowered into a giant toaster', ARRAY['It''s thrown into the crowd', 'It''s frosted by the winning coach', 'It dunks itself in a giant glass of milk', 'It''s crowned king of the bowl', 'It sprints a victory lap', 'It gets doused in sprinkles'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Hakeem Olajuwon and Clyde Drexler starred for which school''s high-flying "Phi Slama Jama" teams?', NULL,
        'Houston', ARRAY['Louisville', 'UNLV', 'Georgetown', 'Memphis State', 'Oklahoma', 'Kansas'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In 2023, which No. 16 seed became only the second ever to beat a No. 1 seed in the men''s tournament?', NULL,
        'Fairleigh Dickinson', ARRAY['Saint Peter''s', 'Oral Roberts', 'Florida Gulf Coast', 'Norfolk State', 'Princeton', 'Vermont'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which "Fab Five" star called a timeout his team didn''t have in the closing seconds of the 1993 NCAA final?', NULL,
        'Chris Webber', ARRAY['Jalen Rose', 'Juwan Howard', 'Jimmy King', 'Ray Jackson', 'Grant Hill', 'Bobby Hurley'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In 2007, which small-division school from Boone, up in the Blue Ridge Mountains, stunned a top-five Big Ten team on the road?', NULL,
        'Appalachian State', ARRAY['James Madison', 'Georgia Southern', 'North Dakota State', 'Montana', 'East Carolina', 'Western Carolina'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which quarterback scored the winning touchdown in the 2006 national title game, ending USC''s 34-game winning streak?', NULL,
        'Vince Young', ARRAY['Matt Leinart', 'Reggie Bush', 'Colt McCoy', 'Major Applewhite', 'Chris Simms', 'Ricky Williams'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which coach, father of coaches Terry and Tommy, won college football national titles in 1993 and 1999?', NULL,
        'Bobby Bowden', ARRAY['Joe Paterno', 'Tom Osborne', 'Lou Holtz', 'Steve Spurrier', 'Barry Switzer', 'Frank Beamer'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Harvard and Yale''s annual football meeting is known simply as what?', NULL,
        'The Game', ARRAY['The Big Game', 'The Classic', 'The Ivy Bowl', 'The Showdown', 'The Old Rivalry', 'The Border War'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Utah''s "Holy War" rivalry pits the Utes against which school?', NULL,
        'BYU', ARRAY['Utah State', 'Boise State', 'Colorado', 'Wyoming', 'Air Force', 'Weber State'], 300, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'The forward pass was made legal in 1906 after which president pushed to make football safer?', NULL,
        'Theodore Roosevelt', ARRAY['Woodrow Wilson', 'William Howard Taft', 'Grover Cleveland', 'William McKinley', 'Franklin D. Roosevelt', 'Calvin Coolidge'], 300, 'Eighteen players died on the field in 1905, the year Roosevelt called the colleges to the White House.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Since 2015, women''s college basketball has been played in what format?', NULL,
        'Four 10-minute quarters', ARRAY['Two 20-minute halves', 'Three 15-minute periods', 'Four 12-minute quarters', 'Two 24-minute halves', 'Four 8-minute quarters', 'Three 20-minute periods'], 300, NULL);

-- 400 points
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Before breaking baseball''s color barrier, Jackie Robinson was the first athlete at his university to letter in how many sports?', NULL,
        'Four sports', ARRAY['Two sports', 'Three sports', 'Five sports', 'Six sports', 'Seven sports'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 1916, the Yellow Jackets beat tiny Cumberland College in college football''s most lopsided game. What was the score?', NULL,
        '222-0', ARRAY['100-0', '128-0', '150-0', '177-0', '199-0', '256-0'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Paul Bunyan''s Axe goes to the winner of which Big Ten football rivalry?', NULL,
        'Wisconsin and Minnesota', ARRAY['Michigan and Michigan State', 'Minnesota and Iowa', 'Wisconsin and Iowa', 'Michigan and Minnesota', 'Illinois and Northwestern', 'Iowa and Nebraska'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Floyd of Rosedale, a trophy two Big Ten neighbors play for, is a bronze statue of what?', NULL,
        'A pig', ARRAY['A bull', 'A horse', 'A goat', 'A badger', 'A bear', 'A dog'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In the 2007 Fiesta Bowl, the team famous for its blue field beat Oklahoma with a 2-point trick play named after what?', NULL,
        'The Statue of Liberty', ARRAY['The Eiffel Tower', 'The Golden Gate Bridge', 'Mount Rushmore', 'The Lincoln Memorial', 'The Washington Monument', 'Lady Justice'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'After a 49-0 blowout in the first Tournament of Roses football game in 1902, what became the big event there until football returned in 1916?', NULL,
        'Chariot races', ARRAY['Bicycle races', 'Rodeos', 'Baseball games', 'Track meets', 'Boxing matches', 'Soccer matches'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'College football''s "Ten-Year War" (1969-78) was a coaching duel between Woody Hayes and whom?', NULL,
        'Bo Schembechler', ARRAY['Bear Bryant', 'Ara Parseghian', 'Darrell Royal', 'Barry Switzer', 'Duffy Daugherty', 'Lou Holtz'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        '"Pistol Pete" Maravich''s college scoring average, set without a 3-point line from 1967 to 1970, was about how many points per game?', NULL,
        'About 44', ARRAY['About 28', 'About 32', 'About 36', 'About 40', 'About 48', 'About 52'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'UConn''s women''s basketball team won how many games in a row from 2014 to 2017?', NULL,
        '111', ARRAY['88', '90', '75', '100', '121', '135'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Who scored 47 points in the 1993 women''s NCAA championship game?', NULL,
        'Sheryl Swoopes', ARRAY['Lisa Leslie', 'Cynthia Cooper', 'Dawn Staley', 'Rebecca Lobo', 'Chamique Holdsclaw', 'Cheryl Miller'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The 1966 NCAA final, retold in the film "Glory Road," saw an all-Black starting five beat which all-white powerhouse?', NULL,
        'Kentucky', ARRAY['Duke', 'UCLA', 'Kansas', 'Louisville', 'Cincinnati', 'Michigan'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which 1966 Heisman winner returned to coach his alma mater to a national title 30 years later?', NULL,
        'Steve Spurrier', ARRAY['Danny Wuerffel', 'Bobby Bowden', 'Lou Holtz', 'Gene Stallings', 'Howard Schnellenberger', 'Barry Switzer'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which 1993 Heisman-winning quarterback skipped the NFL and played in the NBA instead?', NULL,
        'Charlie Ward', ARRAY['Gino Torretta', 'Rashaan Salaam', 'Eric Crouch', 'Chris Weinke', 'Ty Detmer', 'Danny Wuerffel'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which college football star, runner-up for the 1937 Heisman, later became a U.S. Supreme Court justice?', NULL,
        'Byron White', ARRAY['Earl Warren', 'Warren Burger', 'Lewis Powell', 'William Rehnquist', 'Thurgood Marshall', 'Anthony Kennedy'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which Ivy League basketball star became a Rhodes Scholar, a two-time NBA champion and a U.S. senator?', NULL,
        'Bill Bradley', ARRAY['Jack Kemp', 'Kevin Johnson', 'Dave Bing', 'J.C. Watts', 'Steve Largent', 'Tom McMillen'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The first Heisman winner, Jay Berwanger in 1935, played for which school, which gave up big-time football a few years later?', NULL,
        'University of Chicago', ARRAY['Yale', 'Princeton', 'Harvard', 'Columbia', 'Army', 'Penn'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'College hockey''s top player award is named after which Ivy League star who died in a plane crash in 1918?', NULL,
        'Hobey Baker', ARRAY['Walter Camp', 'Lord Stanley', 'Jim Thorpe', 'Frank Boucher', 'Herb Brooks', 'Lester Patrick'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which Yale player and coach is called the "Father of American Football" for inventing downs and the line of scrimmage?', NULL,
        'Walter Camp', ARRAY['Amos Alonzo Stagg', 'Pop Warner', 'John Heisman', 'Knute Rockne', 'Fielding Yost', 'Hobey Baker'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'NFL legend Jim Brown is also in the Lacrosse Hall of Fame for his college career at which school?', NULL,
        'Syracuse', ARRAY['Johns Hopkins', 'Maryland', 'Cornell', 'Navy', 'Penn State', 'Virginia'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Before his 1912 Olympic golds, Jim Thorpe starred in college football at which school?', NULL,
        'Carlisle Indian Industrial School', ARRAY['Haskell Institute', 'Notre Dame', 'Army', 'Harvard', 'Penn', 'Michigan'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'At a 1935 Big Ten meet, Ohio State''s Jesse Owens set or tied four world records in about how long?', NULL,
        '45 minutes', ARRAY['10 minutes', '90 minutes', '3 hours', '6 hours', 'One full day', 'Two days'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which coach''s "Four Corners" stalling offense helped bring the shot clock to college basketball?', NULL,
        'Dean Smith', ARRAY['Roy Williams', 'Frank McGuire', 'Bob Knight', 'Lefty Driesell', 'John Thompson', 'Adolph Rupp'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The 1976 NCAA men''s basketball champions finished the season with what perfect record?', NULL,
        '32-0', ARRAY['29-0', '30-0', '31-0', '33-0', '34-0', '35-0'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which future U.S. president was a star college center in the 1930s and turned down offers from the Detroit Lions and Green Bay Packers?', NULL,
        'Gerald Ford', ARRAY['Ronald Reagan', 'Dwight Eisenhower', 'John F. Kennedy', 'Richard Nixon', 'Herbert Hoover', 'Lyndon Johnson'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which USC women''s basketball legend later became a TV sideline reporter, and is the sister of NBA star Reggie Miller?', NULL,
        'Cheryl Miller', ARRAY['Lisa Leslie', 'Nancy Lieberman', 'Ann Meyers', 'Lynette Woodard', 'Rebecca Lobo', 'Sheryl Swoopes'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'The first college football game, in 1869, was Rutgers against which school?', NULL,
        'Princeton', ARRAY['Harvard', 'Yale', 'Columbia', 'Penn', 'Cornell', 'Brown'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'James Naismith, inventor of basketball, became the first basketball coach at which university?', NULL,
        'Kansas', ARRAY['Springfield College', 'Yale', 'Kentucky', 'Indiana', 'McGill', 'Harvard'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which "NCIS" star was a starting college quarterback and is the son of 1940 Heisman winner Tom Harmon?', NULL,
        'Mark Harmon', ARRAY['Tom Selleck', 'Ed Marinaro', 'Gary Cole', 'Michael Weatherly', 'Kurt Russell', 'Dennis Haysbert'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'In 1984, who became the first Black head coach to win the NCAA men''s basketball title?', NULL,
        'John Thompson', ARRAY['Nolan Richardson', 'Tubby Smith', 'John Chaney', 'George Raveling', 'Clem Haskins', 'Kevin Ollie'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_1', NULL,
        'Which 1970s box-office star was a college running back until injuries ended his football career?', NULL,
        'Burt Reynolds', ARRAY['Clint Eastwood', 'Steve McQueen', 'Robert Redford', 'Paul Newman', 'Charles Bronson', 'Jack Nicholson'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Who hit the buzzer-beating 3-pointer that won the 2016 men''s NCAA title?', NULL,
        'Kris Jenkins', ARRAY['Marcus Paige', 'Ryan Arcidiacono', 'Josh Hart', 'Luke Maye', 'Grayson Allen', 'Jalen Brunson'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Army''s "Mr. Inside" and "Mr. Outside" both won the Heisman in the 1940s. Who were they?', NULL,
        'Doc Blanchard and Glenn Davis', ARRAY['Doak Walker and Bobby Layne', 'Johnny Lujack and Leon Hart', 'Tom Harmon and Forest Evashevski', 'Glenn Davis and Arnold Tucker', 'Leon Hart and Doak Walker', 'Frank Sinkwich and Charley Trippi'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'UNLV''s 1990 title-game win over Duke is still the biggest margin in a final. By how many points?', NULL,
        '30', ARRAY['20', '25', '35', '40', '17', '12'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'In 1950, which New York school won both the NCAA and NIT titles, the only team ever to do so?', NULL,
        'CCNY (City College of New York)', ARRAY['NYU', 'St. John''s', 'Columbia', 'Fordham', 'Manhattan College', 'Long Island University'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which university for deaf students is credited with inventing football''s huddle, to hide its sign language?', NULL,
        'Gallaudet', ARRAY['Galveston', 'Gettysburg', 'Gonzaga', 'Georgetown', 'Grinnell', 'Gannon'], 400, 'Gallaudet''s quarterback Paul Hubbard started the huddle in 1894 so rivals couldn''t read his team''s signs.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which Grambling coach won 408 games, and now has the award for the top FCS coach named after him?', NULL,
        'Eddie Robinson', ARRAY['Doug Williams', 'Steve McNair', 'Bill Walsh', 'John Merritt', 'Jake Gaither', 'Willie Jeffries'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which two Pennsylvania schools play college football''s most-played rivalry, known simply as "The Rivalry"?', NULL,
        'Lafayette and Lehigh', ARRAY['Bucknell and Lafayette', 'Penn and Penn State', 'Villanova and Temple', 'Pitt and Penn State', 'Lehigh and Bucknell', 'Swarthmore and Haverford'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which wrestler lost only once in college, in his final match, then won 1972 Olympic gold without giving up a single point?', NULL,
        'Dan Gable', ARRAY['Cael Sanderson', 'John Smith', 'Kurt Angle', 'Bruce Baumgartner', 'Rulon Gardner', 'Jordan Burroughs'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Stanford and Cal play their "Big Game" for what trophy?', NULL,
        'The Axe', ARRAY['The Victory Bell', 'The Golden Hat', 'The Old Oaken Bucket', 'The Jeweled Shillelagh', 'The Iron Skillet', 'The Golden Egg'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'College football''s Doak Walker Award goes to the nation''s best what?', NULL,
        'Running back', ARRAY['Quarterback', 'Wide receiver', 'Linebacker', 'Kicker', 'Center', 'Punter'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'The Biletnikoff Award goes to college football''s best what?', NULL,
        'Wide receiver', ARRAY['Running back', 'Quarterback', 'Tight end', 'Cornerback', 'Kick returner', 'Punter'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'What does college basketball''s NIT stand for?', NULL,
        'National Invitation Tournament', ARRAY['National Intercollegiate Tournament', 'National Independent Tournament', 'National Indoor Tournament', 'National Interstate Tournament', 'National Inaugural Tournament', 'National Individual Tournament'], 400, 'The NIT began in 1938, a year before the NCAA tournament.');
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which UNLV coach was famous for chewing on a towel on the sideline during games?', NULL,
        'Jerry Tarkanian', ARRAY['Jim Valvano', 'Rollie Massimino', 'John Thompson', 'Denny Crum', 'Lou Carnesecca', 'Bobby Cremins'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'After the Army–Navy game, both teams'' players face the crowd and sing what?', NULL,
        'Their alma maters', ARRAY['The national anthem', '"Anchors Aweigh"', '"God Bless America"', '"America the Beautiful"', 'Their fight songs', 'Taps'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which future president played football for Army and took part in a 1912 game against Jim Thorpe?', NULL,
        'Dwight D. Eisenhower', ARRAY['Ulysses S. Grant', 'Gerald Ford', 'Herbert Hoover', 'Harry Truman', 'John F. Kennedy', 'Calvin Coolidge'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'The Victory Bell goes to the winner of which crosstown rivalry?', NULL,
        'USC vs. UCLA', ARRAY['Stanford vs. Cal', 'Arizona vs. Arizona State', 'Miami vs. Florida State', 'Georgia vs. Georgia Tech', 'Pitt vs. Penn State', 'TCU vs. SMU'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'College football''s Fiesta Bowl is played in which Arizona city?', NULL,
        'Glendale', ARRAY['Tempe', 'Phoenix', 'Tucson', 'Scottsdale', 'Mesa', 'Flagstaff'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Whose joyful, perfect-10 college floor routine went viral in January 2019?', NULL,
        'Katelyn Ohashi', ARRAY['Olivia Dunne', 'Suni Lee', 'Simone Biles', 'Kyla Ross', 'Maggie Nichols', 'Jordan Chiles'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which coach won three women''s NCAA titles at Baylor, then another at a new school in 2023?', NULL,
        'Kim Mulkey', ARRAY['Dawn Staley', 'Geno Auriemma', 'Tara VanDerveer', 'Muffet McGraw', 'Vivian Stringer', 'Pat Summitt'], 400, NULL);
INSERT INTO questions (question_number, game_mode, category, subcategory, faction, question_text, visual_asset, correct_answer, wrong_answers, points, facts)
VALUES ((SELECT COALESCE(MAX(question_number), 0) + 1 FROM questions), 'TRIVI_YEAH_II', 'COLLEGE_ATHLETICS', 'COLLEGE_ATHLETICS_BATCH_2', NULL,
        'Which 1982 Heisman winner left college early to sign with the USFL''s New Jersey Generals?', NULL,
        'Herschel Walker', ARRAY['Bo Jackson', 'Doug Flutie', 'Marcus Allen', 'Earl Campbell', 'Tony Dorsett', 'Eric Dickerson'], 400, NULL);

COMMIT;

-- Check: should return 200.
SELECT COUNT(*) FROM questions WHERE game_mode = 'TRIVI_YEAH_II' AND category = 'COLLEGE_ATHLETICS';
