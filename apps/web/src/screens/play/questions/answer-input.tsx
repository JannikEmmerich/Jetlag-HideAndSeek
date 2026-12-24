import { LIMITS, type AnswerKey, type Question } from '@app/spiel';
import { Choice, Loading, TextField } from '../../../ui/controls.tsx';
import { useRound } from '../round-context.ts';
import { PhotoInput } from './photo.tsx';
import { choiceText } from './wording.ts';

/** Antwort, wie sie gerade eingegeben ist. `photo` ist eine Data-URL. */
export type Draft = { choice: AnswerKey } | { text: string } | { photo: string };

/** Das passende Feld zur Frageart: Auswahl, Text oder Foto */
export function AnswerInput({
  question,
  value,
  onChange,
}: {
  question: Question;
  value: Draft | null;
  onChange: (draft: Draft) => void;
}) {
  const { terrain, overview } = useRound();
  const { kind } = question.topic;
  if (kind === 'photo') {
    return (
      <PhotoInput
        value={value && 'photo' in value ? value.photo : null}
        onChange={(photo) => onChange({ photo })}
      />
    );
  }
  if (kind === 'free') {
    return (
      <TextField
        label="Antwort"
        required
        maxLength={LIMITS.questionText}
        value={value && 'text' in value ? value.text : ''}
        onChange={(event) => onChange({ text: event.target.value })}
      />
    );
  }
  const facts = overview.facts[question.id];
  if (!facts) return <Loading label="Antworten werden geladen" />;
  return (
    <Choice
      label="Antwort"
      value={value && 'choice' in value ? value.choice : null}
      options={facts.answers.map(({ answer }) => ({
        value: answer,
        text: choiceText(question, answer, facts, terrain),
      }))}
      onChange={(choice) => onChange({ choice })}
    />
  );
}
