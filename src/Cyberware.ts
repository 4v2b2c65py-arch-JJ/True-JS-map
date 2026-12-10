// CyberwareBay — prosthetic/cyberware augmentations for persona bodies,
// modelled on real 2025-2026 prosthetic advances (web research, Dec 2026):
//  * BCI tactile neuroprostheses: intracortical microstimulation restoring
//    stable, localized touch in robotic hands (Univ. of Pittsburgh/Chicago,
//    Nature Biomedical Engineering 2024 + Science 2025).
//  * LUKE Arm (Mobius Bionics) / Hero Arm (Open Bionics) / Atom Touch AI arm:
//    thought-controlled dexterity, 3D-printed custom bionics, self-learning
//    neural interfaces adapting to the user's movement patterns.
//  * AMI (agonist-antagonist myoneural interface) surgery + AI bionic legs
//    (Utah Bionic Leg): sensor-fed real-time gait adaptation.
//
// In-sandbox, each augment installs onto YOUR persona body and grants a real
// simulation capability (cortex code loading, on-screen body screening,
// stronger cheat steps, longer sector wake range). Research notes are kept
// with each augment so the fiction stays tied to the reality it cites.

export interface AugmentDef {
  id: string;
  name: string;
  basis: string;
  effect: string;
}

export const AUGMENTS: AugmentDef[] = [
  {
    id: "neuroport",
    name: "Neuroport Link",
    basis: "BCI electrode arrays + intracortical microstimulation tactile feedback (Pitt/Chicago neuroprostheses, 2024-25)",
    effect: "Enables loading your personal cortex code to activate the persona effect.",
  },
  {
    id: "kiroshi",
    name: "Kiroshi-Class Optics",
    basis: "Smart optic/AR prosthetics research; sensor-tagged vision overlays in 2026 bionics coverage",
    effect: "Unlocks ON-SCREEN body screening (filter character bodies by camera view).",
  },
  {
    id: "servo",
    name: "Servo Arm Actuator",
    basis: "LUKE Arm / Atom Touch AI self-learning arm systems (2026): adaptive actuator control",
    effect: "Cheat actuators run at double step: gravity/time cheats apply ×4/÷4 instead of ×2/÷2.",
  },
  {
    id: "armor",
    name: "Subdermal Plating",
    basis: "Advanced socket/liner + protective materials in modern prosthetic systems (2026 reviews)",
    effect: "Sector wake range +30%: distant mesh sectors stay awake longer around your node.",
  },
  {
    id: "randomiser",
    name: "Sense Randomiser",
    basis: "Randomised sensory-substitution channels in experimental prosthetics — the grey-matter amplifier",
    effect: "Grey Matter inhales roll through the randomiser (dissociation gain ×0.5–2.0): deeper senses, randomly enhanced. Vision is never touched.",
  },
  {
    id: "netcard",
    name: "Cortex Network Card",
    basis: "Direct cortex→blood-transmitter→network-card routing (replaces the SeedGate remote-access stub transport)",
    effect: "Cyberware + cortex signals route DIRECTLY: cortex produces the signal, blood transmits it on its carrier frequency, the card connects by IP/server identity. Without it, signals fall back to stub loopback.",
  },
];

export class CyberwareBay {
  private installed = new Set<string>();

  constructor(private onChange: (id: string, installed: boolean) => void) {}

  has(id: string): boolean { return this.installed.has(id); }

  toggle(id: string): boolean {
    const now = !this.installed.has(id);
    if (now) this.installed.add(id); else this.installed.delete(id);
    this.onChange(id, now);
    return now;
  }

  list(): string[] { return Array.from(this.installed); }

  describe(id: string): AugmentDef | undefined {
    return AUGMENTS.find(a => a.id === id);
  }
}
