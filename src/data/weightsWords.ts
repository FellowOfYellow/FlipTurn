// Words that mark a piece as weights or dryland. Coaches rarely write "weights";
// they list the exercises ("3x10 lunges, DB bench, plank 1:00"), so this is a
// long list of exercise names, gear and shorthand.
//
// Write each term in its singular form with spaces between words. The matcher
// also accepts plurals ("lunges"), hyphens ("push-ups") and no space at all
// ("pushups"). Words that also mean something in a swim set ("pull", "jump",
// "push", "fly", "row", "press", "kick", "core") are only listed inside longer
// exercise names, so "pull 200" or "streamline jump from deck" stay swim sets.

export const WEIGHTS_TERMS: string[] = [
  // The category itself
  'weight', 'weight room', 'weight training', 'weightlifting', 'weight lifting', 'lifting', 'lift day',
  'dryland', 'dry land', 'strength training', 'strength and conditioning', 's&c', 'resistance training',
  'gym', 'gym day', 'calisthenic', 'plyometric', 'plyo', 'plyos', 'mobility work', 'prehab',

  // Gear
  'dumbbell', 'dumb bell', 'db', 'dbs', 'barbell', 'bb', 'kettlebell', 'kettle bell', 'kb', 'kbs',
  'med ball', 'medicine ball', 'medball', 'mb', 'slam ball', 'wall ball', 'stability ball', 'swiss ball',
  'bosu', 'bosu ball', 'resistance band', 'theraband', 'thera band', 'mini band', 'loop band', 'band walk',
  'trx', 'suspension trainer', 'cable', 'cable machine', 'smith machine', 'squat rack', 'power rack',
  'weight plate', 'bumper plate', 'ez bar', 'trap bar', 'hex bar', 'sandbag', 'sled', 'sled push',
  'sled pull', 'foam roller', 'foam roll', 'foam rolling', 'jump rope', 'skipping rope', 'battle rope',
  'agility ladder', 'plyo box', 'pull up bar', 'stretch cord', 'stretch cords', 'stretchcord', 'vasa',
  'lb', 'lbs', 'kg', 'kgs', '1rm', 'amrap', 'emom', 'tabata',

  // Legs
  'squat', 'back squat', 'front squat', 'goblet squat', 'air squat', 'body weight squat', 'bodyweight squat',
  'split squat', 'bulgarian split squat', 'bss', 'pistol squat', 'box squat', 'sumo squat', 'overhead squat',
  'jump squat', 'squat jump', 'wall sit', 'lunge', 'walking lunge', 'reverse lunge', 'forward lunge',
  'lateral lunge', 'side lunge', 'curtsy lunge', 'jumping lunge', 'jump lunge', 'lunge jump', 'split jump',
  'step up', 'box step up', 'deadlift', 'dead lift', 'rdl', 'romanian deadlift', 'sldl',
  'stiff leg deadlift', 'single leg deadlift', 'sl rdl', 'sumo deadlift', 'trap bar deadlift', 'good morning',
  'hip thrust', 'glute bridge', 'single leg bridge', 'hamstring curl', 'leg curl', 'nordic curl', 'nordic',
  'leg press', 'leg extension', 'calf raise', 'heel raise', 'toe raise', 'hip abduction', 'hip adduction',
  'clamshell', 'clam shell', 'fire hydrant', 'donkey kick', 'monster walk', 'lateral band walk', 'crab walk',
  'bear crawl', 'inchworm', 'inch worm', 'duck walk',

  // Jumps and plyometrics
  'box jump', 'broad jump', 'standing broad jump', 'tuck jump', 'vertical jump', 'depth jump', 'drop jump',
  'skater', 'skater jump', 'skater hop', 'lateral hop', 'single leg hop', 'bounding', 'pogo',
  'pogo hop', 'hurdle hop', 'hurdle jump', 'star jump', 'jumping jack', 'seal jack', 'burpee', 'sprawl',
  'frog jump', 'ladder drill', 'high knee', 'butt kick', 'butt kicker', 'a skip', 'b skip', 'karaoke',
  'shuttle run', 'line touch', 'cone drill', 'mountain climber',

  // Push
  'push up', 'pushup', 'press up', 'knee push up', 'incline push up', 'decline push up', 'diamond push up',
  'wide push up', 'clap push up', 'plyo push up', 'hand release push up', 'pike push up',
  'bench press', 'incline bench', 'decline bench', 'db bench', 'dumbbell bench', 'chest press',
  'floor press', 'close grip bench', 'overhead press', 'ohp', 'military press', 'shoulder press',
  'db press', 'dumbbell press', 'kb press', 'push press', 'arnold press', 'landmine press', 'z press',
  'dips', 'bench dip', 'tricep dip', 'triceps dip', 'chair dip', 'tricep extension', 'triceps extension',
  'skull crusher', 'tricep pushdown', 'triceps pushdown', 'tricep kickback', 'triceps kickback',
  'chest fly', 'db fly', 'dumbbell fly', 'pec fly', 'cable fly', 'cable crossover',
  'lateral raise', 'side raise', 'front raise', 'rear delt fly', 'reverse fly', 'rear delt raise',
  'y raise', 't raise', 'w raise', 'ytw', 'iytw', 'ity', 'iyt', 'scaption', 'shrug',

  // Pull
  'pull up', 'pullup', 'chin up', 'chinup', 'assisted pull up', 'negative pull up', 'flexed arm hang',
  'dead hang', 'lat pulldown', 'lat pull down', 'pulldown', 'straight arm pulldown',
  'bent over row', 'barbell row', 'db row', 'dumbbell row', 'single arm row', 'one arm row', 'kb row',
  'seated row', 'cable row', 'upright row', 'inverted row', 'ring row', 'trx row', 'renegade row',
  'pendlay row', 't bar row', 'band pull apart', 'pull apart', 'face pull', 'external rotation',
  'internal rotation', 'band external rotation', 'cuban press', 'bicep curl', 'biceps curl', 'curl',
  'hammer curl', 'preacher curl', 'reverse curl', 'wrist curl', 'rope climb',

  // Olympic and power
  'power clean', 'hang clean', 'clean and jerk', 'snatch', 'power snatch', 'hang snatch', 'jerk',
  'thruster', 'kettlebell swing', 'kb swing', 'russian swing', 'turkish get up', 'tgu',
  'farmer carry', 'farmers carry', "farmer's carry", 'farmer walk', 'farmers walk', "farmer's walk",
  'suitcase carry', 'waiter carry', 'overhead carry', 'med ball slam', 'ball slam', 'slam',
  'med ball throw', 'chest pass', 'overhead throw', 'rotational throw', 'scoop toss', 'wall ball shot',

  // Core
  'plank', 'front plank', 'side plank', 'forearm plank', 'high plank', 'plank jack', 'plank shoulder tap',
  'shoulder tap', 'plank up down', 'sit up', 'situp', 'crunch', 'bicycle crunch',
  'reverse crunch', 'oblique crunch', 'v up', 'v sit', 'tuck up', 'jackknife', 'jack knife',
  'leg raise', 'leg lift', 'hanging leg raise', 'hanging leg lift', 'knee raise', 'hanging knee raise',
  'toes to bar', 'toe touch', 'russian twist', 'hollow hold', 'hollow body', 'hollow rock',
  'superman hold', 'arch hold', 'bird dog', 'dead bug', 'pallof press', 'ab wheel', 'ab rollout',
  'rollout', 'windshield wiper', 'woodchop', 'wood chop', 'heel tap', 'l sit', 'boat hold', 'boat pose',
  'core circuit', 'core work', 'abs', 'ab circuit', 'back extension',
  'hyperextension', 'reverse hyper', 'stir the pot', 'copenhagen', 'copenhagen plank',

  // Stretching and mobility done on deck
  'stretch band', 'band stretch', 'hip flexor stretch', 'pigeon stretch', 'world greatest stretch',
  "world's greatest stretch", 'worlds greatest stretch', 'cat cow', 'thoracic rotation', 'shoulder dislocate',
  'arm circle', 'leg swing', 'band dislocate',
]
