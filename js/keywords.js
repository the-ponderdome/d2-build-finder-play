// The hand-kept keyword table. Every piece of the game is tagged with the
// keywords it MAKES (applies, creates, grants) and the ones it USES (triggers
// on, benefits from, spends). Tags come from the piece's description text, so
// they are a best guess: edit this table when a tag is wrong.
//
// Fields:
//   id       stable id used in links and URLs
//   label    what players call it
//   group    heading on the About page
//   element  subclass element it belongs to (null for generic ones)
//   weight   how much a link through this keyword is worth (see scoring.js)
//   match    regex that finds a mention in a sentence
//   state    regex for forms that describe a target that already has it
//            ("jolted targets"): those always count as USES
//   make     regex for forms that always count as MAKES, wherever they are
//   use      regex for forms that always count as USES, wherever they are
//   pickup   true for things you pick up (Orbs, Ionic Traces...): "picking up
//            X" / "collecting X" counts as USES
//   makeOnly / useOnly   the keyword can only be made / only be used
//   implies  keywords you also make when you make this one
//   aliases  extra words the goal search understands

// A condition in front of a word ("while amplified", "while you have Woven
// Mail", "if you are radiant") means the piece needs it, not makes it.
const COND = String.raw`(?:while|when|whenever|if|being|with|have|has|during)\s+(?:you\s+(?:are|have)\s+|you're\s+|your\s+|any\s+|an?\s+|the\s+)*`;
const cond = (root) => new RegExp(COND + root, 'i');
// "jolted targets" is a target that already has it; "become jolted" is not.
const stateWord = (word) => new RegExp(String.raw`(?<!(?:become|becomes|are|is|get|gets|be) )\b${word}\b`, 'i');

export const KEYWORDS = [
  // ---- Solar ----
  { id: 'scorch', label: 'Scorch', group: 'Solar', element: 'solar', weight: 3,
    match: /\bscorch(es|ed|ing)?\b/i, state: stateWord('scorched'), implies: ['debuff'] },
  { id: 'ignition', label: 'Ignition', group: 'Solar', element: 'solar', weight: 3,
    match: /\bignit(e|es|ed|ing|ion|ions)\b/i, state: stateWord('ignited'), use: /\bigniting\b/i },
  { id: 'radiant', label: 'Radiant', group: 'Solar', element: 'solar', weight: 3,
    match: /\bradiant\b/i, state: cond('radiant') },
  { id: 'restoration', label: 'Restoration', group: 'Solar', element: 'solar', weight: 3,
    match: /\brestoration\b/i, state: cond('restoration'), implies: ['healing'] },
  { id: 'cure', label: 'Cure', group: 'Solar', element: 'solar', weight: 2,
    match: /\bcur(e|es|ed|ing)\b/i, implies: ['healing'] },
  { id: 'sunspot', label: 'Sunspots', group: 'Solar', element: 'solar', weight: 3,
    match: /\bsunspots?\b/i, use: /(in|inside|within|through) (a |your )?sunspot/i },
  { id: 'firesprite', label: 'Firesprites', group: 'Solar', element: 'solar', weight: 3, pickup: true,
    match: /\bfiresprites?\b/i, aliases: ['firesprite'] },

  // ---- Arc ----
  { id: 'jolt', label: 'Jolt', group: 'Arc', element: 'arc', weight: 3,
    match: /\bjolt(s|ed|ing)?\b/i, state: stateWord('jolted'), implies: ['debuff'] },
  { id: 'blind', label: 'Blind', group: 'Arc', element: 'arc', weight: 3,
    match: /\bblind(s|ed|ing)?\b/i, state: stateWord('blinded'), implies: ['debuff'] },
  { id: 'amplified', label: 'Amplified', group: 'Arc', element: 'arc', weight: 3,
    match: /\bamplif(y|ies|ied|ying)\b/i, state: cond('amplified'), aliases: ['amplify'] },
  { id: 'speedBooster', label: 'Speed Booster', group: 'Arc', element: 'arc', weight: 2,
    match: /\bspeed booster\b/i },
  { id: 'ionicTrace', label: 'Ionic Traces', group: 'Arc', element: 'arc', weight: 3, pickup: true,
    match: /\bionic traces?\b/i, aliases: ['ionic trace'] },
  { id: 'boltCharge', label: 'Bolt Charge', group: 'Arc', element: 'arc', weight: 3,
    match: /\bbolt charges?\b/i, state: /(with|have|has|consum\w*|while you have) (any |a |max(imum)? |near max |your )?bolt charge/i },

  // ---- Void ----
  { id: 'volatile', label: 'Volatile', group: 'Void', element: 'void', weight: 3,
    match: /\bvolatile\b/i, state: /\bvolatile (targets?|combatants?|enem\w+|foes?|detonations?|explosions?)\b/i, implies: ['debuff'] },
  { id: 'devour', label: 'Devour', group: 'Void', element: 'void', weight: 3,
    match: /\bdevour\b/i, state: cond('devour'), use: /devour (is active|effects)/i, implies: ['healing'] },
  { id: 'invisibility', label: 'Invisibility', group: 'Void', element: 'void', weight: 3,
    match: /\binvisib(le|ility)\b/i, state: cond('invisib'), aliases: ['invis'] },
  { id: 'overshield', label: 'Overshield', group: 'Void', element: 'void', weight: 3,
    match: /\bovershields?\b/i, state: cond('(void )?overshield') },
  { id: 'weaken', label: 'Weaken', group: 'Void', element: 'void', weight: 3,
    match: /\bweaken(s|ed|ing)?\b/i, state: stateWord('weakened'), implies: ['debuff'] },
  { id: 'suppression', label: 'Suppression', group: 'Void', element: 'void', weight: 2,
    match: /\bsuppress(es|ed|ing|ion)?\b/i, state: stateWord('suppressed'), implies: ['debuff'] },
  { id: 'voidBreach', label: 'Void Breaches', group: 'Void', element: 'void', weight: 3, pickup: true,
    match: /\bvoid breach(es)?\b/i, aliases: ['breach', 'void breach'] },

  // ---- Stasis ----
  { id: 'slow', label: 'Slow', group: 'Stasis', element: 'stasis', weight: 3,
    match: /\bslow(s|ed|ing)?\b(?![- ]?(ly|field))/i, state: stateWord('slowed'), implies: ['debuff'] },
  { id: 'freeze', label: 'Freeze', group: 'Stasis', element: 'stasis', weight: 3,
    match: /\b(freez(e|es|ing)|frozen)\b/i, state: stateWord('frozen'), implies: ['debuff'] },
  { id: 'shatter', label: 'Shatter', group: 'Stasis', element: 'stasis', weight: 3,
    match: /\bshatter(s|ed|ing)?\b/i, use: /\bshattering\b/i, makerUses: ['freeze', 'stasisCrystal'] },
  { id: 'stasisCrystal', label: 'Stasis Crystals', group: 'Stasis', element: 'stasis', weight: 3,
    match: /\b(stasis )?crystals?\b/i, use: /(destroy\w*|shatter\w*|break\w*|damag\w*) (an? |the |your )?(small )?(stasis )?crystals?/i, aliases: ['crystal', 'crystals'] },
  { id: 'stasisShard', label: 'Stasis Shards', group: 'Stasis', element: 'stasis', weight: 3, pickup: true,
    match: /\bstasis shards?\b|\bshards? of stasis\b/i, aliases: ['shard', 'shards'] },
  { id: 'frostArmor', label: 'Frost Armor', group: 'Stasis', element: 'stasis', weight: 3,
    match: /\bfrost armor\b/i, state: cond('frost armor') },

  // ---- Strand ----
  { id: 'suspend', label: 'Suspend', group: 'Strand', element: 'strand', weight: 3,
    match: /\bsuspend(s|ed|ing)?\b/i, state: stateWord('suspended'), implies: ['debuff'] },
  { id: 'sever', label: 'Sever', group: 'Strand', element: 'strand', weight: 3,
    match: /\bsever(s|ed|ing)?\b/i, state: stateWord('severed'), implies: ['debuff'] },
  { id: 'unravel', label: 'Unravel', group: 'Strand', element: 'strand', weight: 3,
    match: /\bunravel(s|ed|ing|ling|led)?\b/i, state: stateWord('unravell?ed'), implies: ['debuff'] },
  { id: 'wovenMail', label: 'Woven Mail', group: 'Strand', element: 'strand', weight: 3,
    match: /\bwoven mail\b/i, state: cond('woven mail') },
  { id: 'threadling', label: 'Threadlings', group: 'Strand', element: 'strand', weight: 3,
    match: /\bthreadlings?\b/i, aliases: ['threadling'] },
  { id: 'tangle', label: 'Tangles', group: 'Strand', element: 'strand', weight: 3, pickup: true,
    match: /\btangles?\b/i, use: /(destroy\w*|grappl\w* to|shoot\w*|throw\w*|hit by your|pick\w* (one )?up)( a| an| the| your)? tangles?/i, aliases: ['tangle'] },

  // ---- Prismatic ----
  { id: 'transcendence', label: 'Prismatic Transcendence', group: 'Prismatic', element: 'prismatic', weight: 3,
    match: /\btranscend(ence|ent)\b/i, state: cond('transcend'),
    make: /transcendence energy|dealing damage with light and dark|light and dark energy/i,
    aliases: ['transcendence', 'transcendent', 'prismatic'] },

  // ---- Ability energy ----
  // These are resources: MAKES = refunds or regenerates it, USES = spends it
  // (the ability itself and anything that triggers on using it).
  { id: 'grenadeEnergy', label: 'Grenade energy', group: 'Ability energy', element: null, weight: 2,
    match: /\bgrenades?\b/i,
    make: /grenade (energy|cooldown|recharge|regen\w*|charges?)|bonus to your grenade stat|(recharges?|restores?|refunds?|regenerates?|replenish\w*|reduces?) (your |a |the )?grenade|additional grenade/i,
    use: /(consum\w*|drain\w*|expend\w*|spend\w*) (your |all )?grenade|grenade energy is (fully )?(expended|depleted|consumed)/i,
    aliases: ['grenade', 'grenades', 'grenade spam', 'nades'] },
  { id: 'meleeEnergy', label: 'Melee energy', group: 'Ability energy', element: null, weight: 2,
    match: /\bmelees?\b/i,
    make: /melee (energy|cooldown|recharge|regen\w*|charges?)|bonus to your melee stat|(recharges?|restores?|refunds?|regenerates?|replenish\w*|reduces?) (your |a |the )?melee|additional melee/i,
    use: /(consum\w*|drain\w*|expend\w*|spend\w*) (your |all )?melee|melee energy is (fully )?(expended|depleted|consumed)/i,
    aliases: ['melee', 'melee spam', 'punch'] },
  { id: 'classEnergy', label: 'Class ability energy', group: 'Ability energy', element: null, weight: 2,
    match: /\b(class ability|class abilities|dodg(e|es|ing)|rifts?|barricades?|thruster)\b/i,
    make: /(class ability|dodge|rift|barricade) (energy|cooldown|recharge|regen\w*)|(dodge|rift|barricade) (recharges|charges faster)|(recharges?|restores?|refunds?|return) (your |a |the )?(class ability|dodge|rift|barricade)|bonus to your class stat/i,
    use: /(consum\w*|drain\w*|expend\w*|spend\w*) (your |all )?class ability|class ability energy is (fully )?(expended|depleted|consumed)/i,
    aliases: ['class ability', 'dodge', 'rift', 'barricade'] },
  { id: 'superEnergy', label: 'Super energy', group: 'Ability energy', element: null, weight: 2,
    match: /\bsupers?\b(?! (is |are )?equipped| stat)/i,
    make: /super (energy|regen\w*|recharge)|bonus to your super stat|refunds? super/i,
    aliases: ['super'] },

  // ---- Shared buffs, pickups and outcomes ----
  { id: 'orbs', label: 'Orbs of Power', group: 'Shared', element: null, weight: 3, pickup: true,
    match: /\borbs? of power\b/i, aliases: ['orb', 'orbs', 'orbs of power'] },
  { id: 'armorCharge', label: 'Armor Charge', group: 'Shared', element: null, weight: 3,
    match: /\barmor charges?\b/i, state: /(while you have|with|per|for each|any) (any |at least one |an? )?armor charge|armor charge (is |are )?(consumed|decays)|consum\w* (an |your |all )?armor charge/i },
  { id: 'healing', label: 'Healing', group: 'Shared', element: null, weight: 2,
    match: /\b(heal(s|ed|ing)?|health regen\w*|restore\w* (\w+ )?health|regenerat\w* health|regain health)\b/i,
    use: /healing (allies|an ally)|(heal|healing) (grenades?|rift)/i, aliases: ['heal', 'heals', 'survivability'] },
  { id: 'damageBuff', label: 'Damage buffs', group: 'Shared', element: null, weight: 1, makeOnly: true,
    match: /(increas\w* (the |its |their |your )?(\w+ )?damage|bonus damage|(deals?|do|does) (more|additional|increased|bonus|significantly more|massively increased) (\w+ )?damage|damage (bonus|buff)|more damage|significant damage bonus|empowered)/i,
    aliases: ['damage', 'dps', 'damage buff'] },
  { id: 'debuff', label: 'Debuffs', group: 'Shared', element: null, weight: 1,
    match: /\b(debuff(s|ed)?)\b/i, state: /\bdebuff(ed|s)?\b/i, useOnly: true, aliases: ['debuff', 'debuffs'] },
  { id: 'finalBlows', label: 'Final blows', group: 'Shared', element: null, weight: 1, useOnly: true,
    match: /\b(final blows?|defeat(ing|s)? (a |an |any |nearby )?(targets?|combatants?|enem\w+|foes?))\b/i, aliases: ['kills', 'final blow', 'add clear'] },
  { id: 'precision', label: 'Precision hits', group: 'Shared', element: null, weight: 1,
    match: /\bprecision\b/i, aliases: ['crits', 'headshots', 'precision'] },

  // ---- Champions ----
  { id: 'barrier', label: 'Barrier Champions', group: 'Champions', element: null, weight: 1, makeOnly: true,
    match: /\b(barrier champions?|shield-piercing|anti-barrier)\b/i, aliases: ['barrier', 'anti-barrier'] },
  { id: 'overload', label: 'Overload Champions', group: 'Champions', element: null, weight: 1, makeOnly: true,
    match: /\b(overload champions?|overload (hand cannon|auto rifle|submachine gun|machine guns?|grenades?|bow|sword|glaive))\b/i, aliases: ['overload'] },
  { id: 'unstoppable', label: 'Unstoppable Champions', group: 'Champions', element: null, weight: 1, makeOnly: true,
    match: /\b(unstoppable champions?|unstoppable (hand cannon|auto rifle|scout rifle|sniper rifle|glaive|pulse rifle|shotgun|bow))\b/i, aliases: ['unstoppable'] },

  // ---- Elemental weapons ----
  // Exotic weapons of an element MAKE these; text such as "Arc weapon final
  // blows" USES them.
  ...['arc', 'solar', 'void', 'stasis', 'strand'].map((el) => ({
    id: `${el}Weapons`, label: `${el[0].toUpperCase()}${el.slice(1)} weapons`, group: 'Weapons', element: el, weight: 2, useOnly: true,
    match: new RegExp(String.raw`\b${el} (weapons?|special|heavy|primary|ammo)\b`, 'i'),
  })),
];

export const KEYWORD_BY_ID = Object.fromEntries(KEYWORDS.map((k) => [k.id, k]));

// Goals players ask for that mean more than one keyword.
export const PRESETS = [
  { id: 'grenade-spam', label: 'Grenade spam', keywords: ['grenadeEnergy'], aliases: ['grenade spam', 'nade spam'] },
  { id: 'melee-spam', label: 'Melee spam', keywords: ['meleeEnergy'], aliases: ['melee spam', 'punch build'] },
  { id: 'freeze-shatter', label: 'Freeze/Shatter', keywords: ['freeze', 'shatter', 'stasisCrystal'], aliases: ['freeze/shatter', 'freeze shatter', 'freeze and shatter'] },
  { id: 'orb-economy', label: 'Orb economy', keywords: ['orbs', 'armorCharge'], aliases: ['orb economy'] },
  { id: 'survival', label: 'Survival', keywords: ['healing', 'overshield', 'wovenMail', 'frostArmor', 'restoration'], aliases: ['survival', 'tank', 'tanky'] },
  { id: 'debuff-everything', label: 'Debuff everything', keywords: ['debuff', 'jolt', 'scorch', 'weaken', 'slow', 'sever'], aliases: ['debuffs everywhere'] },
];

// Resolve a goal word (keyword id, label, alias or preset) to keyword ids.
export function resolveGoal(word) {
  const w = String(word).trim().toLowerCase();
  if (!w) return null;
  const preset = PRESETS.find((p) => p.id === w || p.label.toLowerCase() === w || (p.aliases || []).includes(w));
  if (preset) return { id: preset.id, label: preset.label, keywords: preset.keywords };
  const kw = KEYWORDS.find((k) => k.id.toLowerCase() === w || k.label.toLowerCase() === w || (k.aliases || []).includes(w));
  if (kw) return { id: kw.id, label: kw.label, keywords: [kw.id] };
  return null;
}
