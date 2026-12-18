// A deck's card flow and interaction read from rules text, for deck_stats: how its cards get more cards,
// and what its answers can reach, how fast and how cheaply.
import { isLand } from '../core/card.mjs';
import { CARD_ADVANTAGE, cardFlow } from './card-flow.mjs';
import { ANSWER_TYPES, interactionOf } from './interaction.mjs';

const sum = (items) => items.reduce((total, { quantity }) => total + quantity, 0);

// read is the deck's entries as { entry, card }.
export function flowSummary(read) {
  const flows = read
    .filter(({ card }) => !isLand(card))
    .map(({ entry, card }) => ({ name: card.name, quantity: entry.quantity, kind: cardFlow(card) }))
    .filter(({ kind }) => kind);
  const ofKind = (kind) => sum(flows.filter((flow) => flow.kind === kind));
  return {
    cardAdvantage: sum(flows.filter(({ kind }) => CARD_ADVANTAGE.includes(kind))),
    engine: ofKind('engine'),
    burst: ofKind('burst'),
    impulse: ofKind('impulse'),
    wheel: ofKind('wheel'),
    cantrip: ofKind('cantrip'),
    selection: ofKind('selection'),
  };
}

export function interactionSummary(read) {
  const answers = read
    .map(({ entry, card }) => ({ name: card.name, quantity: entry.quantity, ...interactionOf(card) }))
    .filter(({ targets }) => targets);
  const targeted = answers.filter(({ targets }) => targets.length);
  const wipes = answers.filter(({ wipe }) => wipe);
  return {
    targeted: sum(targeted),
    instant: sum(targeted.filter(({ instant }) => instant)),
    cheap: sum(targeted.filter(({ cheap }) => cheap)),
    answers: Object.fromEntries(
      ANSWER_TYPES.map((type) => [
        type,
        sum(answers.filter(({ targets, wipe }) => targets.includes(type) || wipe?.types.includes(type))),
      ]),
    ),
    wipes: sum(wipes),
    oneSided: sum(wipes.filter(({ wipe }) => wipe.oneSided)),
  };
}

export function flowLines(flow) {
  return [
    `Card advantage by rules text (2+ cards from one card): ${flow.cardAdvantage} (engine ${flow.engine}, burst ${flow.burst}, impulse ${flow.impulse}, wheel ${flow.wheel}) · cantrips ${flow.cantrip} · selection ${flow.selection}`,
  ];
}

export function interactionLines(interaction) {
  const reach = ANSWER_TYPES.map((type) => `${type} ${interaction.answers[type]}`).join(', ');
  return [
    `Interaction by rules text: ${interaction.targeted} targeted (instant speed ${interaction.instant}, mana value 2 or less ${interaction.cheap}); wipes ${interaction.wipes} (one-sided ${interaction.oneSided}); answers to ${reach}`,
  ];
}
