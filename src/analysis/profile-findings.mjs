// verify_deck's notes from deck_stats' measurements: labels that disagree with rules text, a commander the
// lands and ramp rarely cast on time, a color short of Karsten's sources, and too few answers to artifacts
// or enchantments. Notes, not errors: a deck can depart from a framework for a reason it explains.
import { isCommanderFormat } from '../core/formats.mjs';
import { note } from '../core/rules.mjs';
import { MAX_TURN } from './castability.mjs';

// Below this share of games by the turn after its mana value, a commander's casting is noted.
export const CASTABLE_BY_NEXT_TURN = 0.5;
// A color this many sources short of Karsten's number is noted.
export const SOURCES_SHORT = 2;
// EDHREC: "at least two or three" answers to artifacts and to enchantments.
export const PERMANENT_ANSWERS = 2;

const names = (items) => items.map(({ card }) => card.name).join(', ');
const percent = (chance) => `${Math.round(chance * 100)}%`;

function rampFindings({ ramp }) {
  const findings = [];
  if (ramp.labelledNotRamp.length) {
    findings.push(
      note(
        `ramp: labelled ramp but not ramp by rules text: ${names(ramp.labelledNotRamp)}; relabel them, or set_mana where the reading is wrong`,
      ),
    );
  }
  if (ramp.unlabelledMakers.length) {
    findings.push(note(`ramp: makes mana but isn't labelled ramp: ${names(ramp.unlabelledMakers)}`));
  }
  return findings;
}

function castingFindings({ casting }) {
  return casting.flatMap(({ name, manaValue, byTurn }) => {
    const turn = Math.min(manaValue + 1, MAX_TURN);
    const { chance } = byTurn[turn - 1];
    if (chance >= CASTABLE_BY_NEXT_TURN) return [];
    return [
      note(
        `casting: lands and ramp alone cast ${name} by turn ${turn} in ${percent(chance)} of games; add ramp or lands, or explain it`,
      ),
    ];
  });
}

function sourceFindings({ manaBase }) {
  if (!manaBase) return [];
  return manaBase.needs
    .filter(({ needed, have }) => needed - have >= SOURCES_SHORT)
    .map(({ color, needed, have, card }) =>
      note(
        `colors: ${have.toFixed(1)} ${color} sources against Karsten's ${needed} for ${card.name}; add ${color} sources or explain it`,
      ),
    );
}

function answerFindings({ interaction }, deck) {
  if (!isCommanderFormat(deck.format)) return [];
  return ['artifact', 'enchantment']
    .filter((type) => interaction.answers[type] < PERMANENT_ANSWERS)
    .map((type) =>
      note(
        `interaction: ${interaction.answers[type]} answers to ${type}s by rules text; EDHREC suggests at least two or three`,
      ),
    );
}

// The notes for verify_deck, from measuredStats' profile.
export function profileFindings(stats, deck) {
  const { profile } = stats;
  if (!profile) return [];
  return [
    ...rampFindings(profile),
    ...castingFindings(profile),
    ...sourceFindings(profile),
    ...answerFindings(profile, deck),
  ];
}
