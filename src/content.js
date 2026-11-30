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
    what: 'Air flows from left to right, the road moves under the car like the rolling road of a real wind tunnel. A normal road car is shaped for low drag and comfort: at speed, the air flowing over its curved roof actually lifts it slightly.',
    look: 'Watch the smoke split at the nose, accelerate over the roof and tumble in the wake behind the tail. The numbers below show drag and downforce: a negative downforce means lift.',
  },
  lowered: {
    title: 'Lower ride height',
    what: 'With the car closer to the road, less air squeezes underneath, and the air that does has to speed up. Faster air has lower pressure, so the car is sucked towards the road.',
    look: 'Switch to Pressure: the gap under the car turns blue (low pressure).',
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
    what: 'Every part works with the others: the splitter and canards load the front, the floor and diffuser make downforce over the whole length of the car, and the wing balances the rear. Drag is higher than the road car, but the downforce lets the car corner much faster.',
    look: 'Compare the numbers with the road car: look at the change in downforce, drag and front/rear balance.',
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
