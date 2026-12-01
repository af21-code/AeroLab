// @ts-check
import { PART } from './geometry.js';

/**
 * Plain-language explanations shown in the explain panel.
 * Each entry: what the part is, why it works, and what to look at on screen.
 * @type {Record<string, {title: string, what: string, look: string, mode?: number}>}
 */
export const EXPLAIN = {
  intro: {
    title: 'A road car in the wind tunnel',
    what: 'Air flows from left to right, the road moves under the car like the rolling road of a real wind tunnel. A normal road car is shaped for low drag, space and comfort: at speed, the fast air flowing over its curved roof has low pressure, so the car is lifted.',
    look: 'Watch the smoke split at the nose, accelerate over the roof and tumble in the wake behind the tail. The telemetry below shows lift or downforce, drag, and how the vertical load is shared between the front and rear axles.',
  },
  lowered: {
    title: 'Lower ride height',
    what: 'Lowering the car changes how much air goes underneath. But on its own it is not enough: with the bumpy underside of a road car, the narrow gap chokes the air, which slows down and builds up pressure under the car, so the car can even lift more. Lowering pays off together with a smooth floor, the next step.',
    look: 'Switch to Pressure and look under the car: red means the trapped air is pushing the car up.',
    mode: 2,
  },
  flatFloor: {
    title: 'Flat floor',
    what: 'The underside of a road car is full of exhaust pipes, tanks and suspension parts. They slow the air down and make it turbulent. A smooth floor keeps the air under the car fast and clean.',
    look: 'Compare the speed under the car before and after: the underbody flow becomes faster and more even.',
    mode: 1,
  },
  splitter: {
    title: 'Front splitter',
    what: 'A flat blade sticking out under the nose. Air hitting the bumper piles up on top of it (high pressure), while the air below it speeds up into the gap (low pressure). The difference pushes the front of the car down.',
    look: 'In Pressure view: red above the splitter, blue below it.',
    mode: 2,
  },
  canards: {
    title: 'Canards (dive planes)',
    what: 'Small wings on the corners of the front bumper. They deflect air upwards, and by reaction the front of the car is pushed down. On a real car they also create swirling vortices along the sides; a 2D side view only shows the first effect.',
    look: 'Look at the smoke bending upwards just in front of the bumper.',
    mode: 0,
  },
  ducts: {
    title: 'Cooling duct and hood vent',
    what: 'Air enters the bumper, crosses the radiator and leaves through a vent in the bonnet instead of under the car. Releasing it on top reduces the high pressure under the nose and cuts front lift. (The radiator itself is not simulated.)',
    look: 'Follow the smoke through the channel and out of the bonnet.',
    mode: 0,
  },
  ducktail: {
    title: 'Ducktail spoiler',
    what: 'A small lip on the boot lid, typical of road sports cars. It makes the air leave the car higher and earlier, which reduces lift at the rear with only a little extra drag.',
    look: 'Watch where the smoke separates from the tail.',
    mode: 0,
  },
  diffuser: {
    title: 'Rear diffuser',
    what: 'The floor rises at the back like a ramp. Air under the car slows down gradually and recovers pressure, which lets the air under the rest of the floor run faster and at lower pressure: the whole floor makes more downforce.',
    look: 'In Pressure view, the blue area under the car grows and becomes stronger.',
    mode: 2,
  },
  rearWing: {
    title: 'Rear wing',
    what: 'An aircraft wing mounted upside down. It turns the air upwards, and the pressure difference between its two surfaces pushes the rear of the car down. More angle means more downforce, but also more drag.',
    look: 'Move the wing-angle slider and watch downforce and drag in the telemetry.',
    mode: 2,
  },
  gt3: {
    title: 'Now it is a GT3 car',
    what: 'Every part works with the others: the floor and diffuser make the air under the car fast and low-pressure, the splitter and canards work on the front, and the wing loads the rear. Together they cancel the lift of the road car and push it towards downforce; on a real car, where air also flows around the sides, the effect is much stronger. Drag goes up, but the extra grip lets the car corner much faster.',
    look: 'Compare with the road car in the telemetry: the change in downforce, the higher drag and the load on each axle.',
  },
};

/** Names of the parts in the telemetry breakdown. */
export const PART_NAMES = {
  [PART.BODY]: 'Body',
  [PART.SPLITTER]: 'Splitter',
  [PART.CANARDS]: 'Canards',
  [PART.DUCKTAIL]: 'Ducktail',
  [PART.REAR_WING]: 'Rear wing',
  [PART.DIFFUSER]: 'Diffuser',
  [PART.FLOOR]: 'Flat floor',
};

/** Visual modes and their legends. */
export const MODES = [
  { name: 'Smoke', legend: 'Smoke streaks released upstream show the path of the air.' },
  { name: 'Speed', legend: 'Air speed: blue is slow, red is fast (relative to the incoming air).' },
  { name: 'Pressure', legend: 'Pressure: red is higher than the incoming air (pushes), blue is lower (sucks).' },
  { name: 'Vorticity', legend: 'Vorticity: red and blue show air spinning in opposite directions (turbulence and wake).' },
];
