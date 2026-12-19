import { createElement, api } from '../stash';

export const genderLabel = (value: string) =>
  ({
    NON_BINARY: 'Non-binary',
    TRANSGENDER_MALE: 'Transgender male',
    TRANSGENDER_FEMALE: 'Transgender female',
  })[value] ||
  value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
// Same Font Awesome mapping and gender-icon styling as Stash's GenderIcon.tsx.
export function GenderIcon({ gender }: { gender: string }) {
  const icons = api.libraries.FontAwesomeSolid;
  const name =
    gender === 'UNKNOWN'
      ? 'faQuestion'
      : gender === 'MALE'
        ? 'faMars'
        : gender === 'FEMALE'
          ? 'faVenus'
          : gender === 'NON_BINARY'
            ? 'faNonBinary'
            : 'faTransgenderAlt';
  if (!gender || !icons?.[name]) return null;
  return (
    <span className="sc-gender-icon" title={genderLabel(gender)}>
      <api.libraries.ReactFontAwesome.FontAwesomeIcon
        icon={icons[name]}
        className="gender-icon"
        data-gender={gender}
        aria-label={genderLabel(gender)}
      />
    </span>
  );
}
