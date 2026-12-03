/** What to do about it: for each check the motion lab can flag, a couple of drills a coach can run this week, with a
 * dose and the one thing to watch. The landing and knee drills are the staples of the neuromuscular training
 * programs (PEP, Sportsmetrics and their relatives) that cut ACL injuries in young female athletes: jump-landing
 * technique with feedback, hip and trunk strength, balance, done two or three times a week, all season. */
export interface Drill { name: string; dose: string; how: string }

const KNEES: Drill[] = [
  { name: "Drop and stick", dose: "3 × 6, off a 30 cm box", how: "Step off, land on both feet and freeze for two seconds. Knees push out over the 2nd and 3rd toes; a partner watches from the front." },
  { name: "Banded squat jumps", dose: "3 × 8", how: "A mini-band just above the knees. Jump and land softly while pushing the knees out against the band." },
  { name: "Side-lying clams and lateral band walks", dose: "2 × 15 each side", how: "The hip muscles that hold the knee out. Slow, no rocking." },
];
const STIFF: Drill[] = [
  { name: "Quiet landings", dose: "3 × 6 jumps", how: "Land so softly nobody hears it: toes first, then heels, sinking through the hips and knees. Loud means stiff." },
  { name: "Deceleration squat", dose: "3 × 5", how: "Jump, land, and keep sinking to a half squat over a full second before standing up." },
];
const TRUNK: Drill[] = [
  { name: "Side planks", dose: "3 × 20–30 s each side", how: "A straight line from head to feet; the trunk muscles that stop the lean on landing." },
  { name: "Single-leg hop and hold", dose: "2 × 5 each leg", how: "Hop forward, land on one leg, hold three seconds with the chest up and the hips level." },
];
const EVEN: Drill[] = [
  { name: "Single-leg box squats", dose: "3 × 6 each leg, weaker leg first", how: "Sit back to a box on one leg and stand without the knee caving. Do one extra set on the weaker side." },
  { name: "Two-foot jump rope", dose: "3 × 30 s", how: "Both feet leave and land together every bounce." },
];

export const DRILLS: Record<string, Drill[]> = {
  // knees caving
  valgus: KNEES, "valgus-ic": KNEES, "valgus-plant": KNEES, "tj-valgus": KNEES,
  // stiff landings
  "ic-knee": STIFF, "land-knee": STIFF, "knee-disp": STIFF, "toe-heel": STIFF, "ic-hip": STIFF,
  "trunk-disp": [{ name: "Hip-hinge landings", dose: "3 × 6", how: "Land and fold at the hips, chest over the knees, hands reaching to the knees. Stiff and upright puts the load on the knee." }, ...STIFF.slice(0, 1)],
  "ic-trunk": [{ name: "Hip-hinge landings", dose: "3 × 6", how: "Land and fold at the hips, chest over the knees. An upright trunk at touchdown means the legs take it all." }],
  "lat-trunk": TRUNK, asym: EVEN, "two-feet": EVEN, "tj-timing": EVEN, "tj-uneven": EVEN,
  stance: [{ name: "Tape-line landings", dose: "3 × 6", how: "Two tape marks shoulder width apart. Jump and land with a foot on each, every time." }],
  "tj-width": [{ name: "Tape-line landings", dose: "3 × 6", how: "Two tape marks shoulder width apart. Jump and land with a foot on each, every time." }],
  "tj-stagger": [{ name: "Line jumps", dose: "3 × 10", how: "Toes on a line, jump forward and back keeping both feet level with each other." }],
  "tj-thighs": [{ name: "Tuck jump progressions", dose: "3 × 5", how: "Single tuck jumps first, knees to the chest, stick the landing. Chain them only once each one is clean." }],
  "tj-pause": [{ name: "Pogo jumps", dose: "3 × 15 s", how: "Small, quick, stiff-ankle bounces: get off the floor fast and keep going." }],
  "tj-spot": [{ name: "Target-spot tucks", dose: "3 × 5", how: "Land on an X of tape every jump. Drifting means the jump isn't straight up." }],
  "tj-decline": [{ name: "Short sets, perfect reps", dose: "5 × 5 s of tucks", how: "Stop the set before form breaks. Build to 10 s over weeks." }],
  "block-drift": [{ name: "Shuffle, stop, jump", dose: "3 × 6 each way", how: "Two shuffles along the net, plant hard on the outside foot, and jump straight up over a tape mark. Land on the mark." }],
  square: [{ name: "Crossover with a square-up", dose: "3 × 5 each way", how: "Crossover along the net; on the last step turn the hips and shoulders back to the net before jumping. A partner across the net calls it." }],
  "over-net": [{ name: "Block jumps with a reach", dose: "3 × 8", how: "Quick load, jump, and press both hands as high and as far over the tape as you can. Mark the reach on the antenna." }],
  // the approach and the jump
  load: [{ name: "Approach to the plant", dose: "3 × 6", how: "Run the approach and freeze in the plant: hips back, knees bent, arms back. Hold two seconds." }],
  "arms-back": [{ name: "Arm-swing approach", dose: "3 × 6", how: "Approach without a ball; on the big step, swing both arms all the way back and up behind you, then drive them up." }],
  "orient-step": [{ name: "Long-step ladder", dose: "4 × 3 approaches", how: "Tape marks for the approach; the second-to-last mark is a long, fast step. Lengthen it a few inches a week." }],
  brake: [{ name: "Heel-plant approach", dose: "3 × 6", how: "On the last two steps plant heel-first in front of the hips to turn speed into height." }],
  approach: [{ name: "Build-up approaches", dose: "4 × 4", how: "Slow, faster, fastest: each approach a little quicker while staying in control of the plant." }],
  jump: [{ name: "Box jumps", dose: "3 × 5", how: "Full arm swing, land softly on the box. Rest a full minute: quality over volume." }, { name: "Approach jumps to a target", dose: "3 × 6", how: "Touch a high target off the full approach." }],
  extend: [{ name: "Reach jumps", dose: "3 × 6", how: "Jump and reach to full extension: ankles, knees and hips straight, arms up." }],
  // the arm
  bow: [{ name: "Bow-and-arrow wall drill", dose: "3 × 10", how: "Stand by a wall, draw the hitting elbow back high (above the shoulder), bow hand pointing up, then swing through." }],
  draw: [{ name: "Bow-and-arrow wall drill", dose: "3 × 10", how: "Draw the elbow back high, behind the head, before the swing." }],
  high: [{ name: "Reach-and-snap off a box", dose: "3 × 10", how: "Stand on a box, toss, and hit at full reach. Contact high and in front." }],
  reach: [{ name: "Reach-and-snap off a box", dose: "3 × 10", how: "Contact with a long, firm arm at the top." }],
  "arm-up": [{ name: "Reach-and-snap off a box", dose: "3 × 10", how: "Arm close to the ear at contact, not out to the side." }],
  snap: [{ name: "Wall snaps", dose: "3 × 15", how: "One hand, close to the wall: snap the wrist over the ball so it hits the floor and bounces up to the wall." }],
  sequence: [{ name: "Step-and-throw", dose: "3 × 10", how: "Throw a ball overhand hard: hips and trunk turn first, then the arm. The same order as the swing." }],
  "trunk-snap": [{ name: "Medicine-ball overhead slams", dose: "3 × 8", how: "Arch back, then crunch forward and slam: the trunk snap that powers the arm." }],
  "in-front": [{ name: "Toss-and-catch in front", dose: "2 × 10", how: "Toss and catch the ball out in front of the hitting shoulder, where contact should be." }],
  // serve
  toss: [{ name: "Toss only", dose: "20 tosses", how: "Toss and let it drop: it should land on the front toe every time, just above where you'd hit it." }],
  weight: [{ name: "Step-and-serve", dose: "2 × 10", how: "Step onto the front foot as the toss goes up, finish with the weight forward." }],
  // passing
  swing: [{ name: "Freeze the platform", dose: "3 × 10 passes", how: "Pass and hold the finish for two seconds, arms still angled at the target. No lift after contact." }],
  lean: [{ name: "Ready-position holds", dose: "3 × 20 s", how: "Feet wide, weight on the balls of the feet, shoulders over the knees. Partner taps the back to check balance." }],
  "feet-first": [{ name: "Move then platform", dose: "3 × 10", how: "Shuffle to the ball with the arms loose; join the hands only as you arrive and stop." }],
  platform: [{ name: "Partner passing, straight arms", dose: "3 × 20", how: "Thumbs together, elbows locked, pass off the forearms, not the wrists." }],
  low: [{ name: "Low passing", dose: "3 × 15", how: "Pass from a deep stance: hips down, knees bent, so the legs do the work." }],
  feet: [{ name: "Beat the ball", dose: "3 × 10", how: "Coach tosses short and wide; get there and stop before the ball arrives, then pass." }],
  height: [{ name: "Pass from the waist", dose: "3 × 15", how: "Let the ball drop to between the waist and the chest before playing it." }],
  // setting
  "legs-first": [{ name: "Squat sets", dose: "3 × 10", how: "Set from a low stance and push from the legs first, arms finishing it. Feel the legs start the ball." }],
  finish: [{ name: "Long finish", dose: "3 × 15 sets to a target", how: "Follow the ball and hold the finish: arms long, up and out toward the target." }],
  disguise: [{ name: "Same-look sets", dose: "3 × 10, coach calls front or back late", how: "The same body for both: only the hands decide. A partner across the net guesses." }],
  forehead: [{ name: "Ball-to-forehead catches", dose: "2 × 15", how: "Catch the ball in setting shape at the forehead, then set it. Get under it." }],
  even: [{ name: "Wall sets", dose: "3 × 30", how: "Both hands push equally against the wall; the ball should come straight back." }],
  "jump-set": [{ name: "Jump-set timing", dose: "3 × 10", how: "Toss to yourself, jump and set at the very top of the jump." }],
  gct: [{ name: "Pogo jumps", dose: "3 × 15 s", how: "Quick, stiff-ankle bounces: get off the floor fast." }],
  rsi: [{ name: "Low drop jumps", dose: "3 × 5", how: "Off a 20–30 cm box: land and bounce straight back up as fast as you can." }],
};

/** The drills for a rep: the checks to work on first, then the close ones, a few at most. */
export function drillsFor(metrics: { id: string; label: string; status: string }[], max = 3): { label: string; drills: Drill[] }[] {
  const out: { label: string; drills: Drill[] }[] = [], seen = new Set<Drill[]>();
  for (const st of ["work", "ok"]) for (const m of metrics) {
    if (m.status !== st || !DRILLS[m.id] || seen.has(DRILLS[m.id]) || out.length >= max) continue;
    seen.add(DRILLS[m.id]); out.push({ label: m.label, drills: DRILLS[m.id] });
  }
  return out;
}
