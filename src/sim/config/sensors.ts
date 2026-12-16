/**
 * The boat's own active sensors: the active sonar (the bow array
 * transmitting) and the radar on the radar mast. APPROX: values of the right
 * order for the classes, chosen for play.
 */
const DEG = Math.PI / 180;

export const SENSORS = {
  /** The active sonar. APPROX [U83]. */
  ping: {
    /** Source level [dB re 1 µPa @ 1 m] and detection threshold [dB]. */
    level: 215,
    threshold: 10,
    /** Least time between two pings [s]. */
    interval: 10,
    /** Echoes come back from no further than this [m]. */
    range: 12000,
    /** Target strength by vessel kind [dB]. APPROX [U83]. */
    targetStrength: { freighter: 25, ferry: 25, fishing: 10, sail: 5 } as Record<string, number>,
    /** Target strength of another submarine [dB]: 10–25 dB from bow to beam aspect, the middle taken. APPROX [U83]. */
    submarineStrength: 15,
    /** Target strength of a wreck on the bottom [dB]. APPROX. */
    wreckStrength: 20,
    /** Range error (fraction) and bearing error [rad] of an echo. APPROX. */
    rangeError: 0.004,
    bearingError: 1 * DEG,
  },
  /** Another submarine as the operator hears it. */
  submarine: {
    /** Propeller blades: a skewed seven-bladed screw, usual on modern boats. APPROX. */
    blades: 7,
  },
  radar: {
    /** Seconds per sweep, and the most it shows [m]. */
    sweep: 3,
    maxRange: 24000,
    /** Mast height above the water of other vessels [m]. APPROX. */
    targetHeight: { freighter: 25, ferry: 28, fishing: 6, sail: 14 } as Record<string, number>,
    /** In a sea with waves higher than this [m], small boats hide in the clutter within `clutterRange`. */
    clutterWave: 1.5,
    clutterRange: 2500,
    /** A submarine's sail and masts are a small target: none smaller than this above the water [m]. APPROX. */
    submarineMinHeight: 0.5,
    /** Range error (fraction) and bearing error [rad] of an echo. APPROX. */
    rangeError: 0.003,
    bearingError: 0.5 * DEG,
  },
} as const;
