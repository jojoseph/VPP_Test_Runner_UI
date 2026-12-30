import { launchNames, launchTypes, type LaunchType } from '../src/area.ts';
import type { SettingName } from '../src/settings-rules.ts';

export interface LaunchField {
  name: Exclude<SettingName, 'headed' | 'languages'>;
  options?: string[];
  help?: string;
}
interface LaunchForm {
  /** One line on the button that chooses it. */
  about: string;
  fields: LaunchField[];
}

const fullUrl = (note: string) =>
  `Optional. Opens this address instead of creating one. ${note} It stays on this PC and is left out of exported suites.`;

/**
 * What each launch type asks for. The Tests and Settings screens are made from this list.
 * To add a launch type, add it to src/area.ts and here. Nothing else on the screens changes.
 */
export const launchForms: Record<LaunchType, LaunchForm> = {
  multi: {
    about: 'A lobby with games and sub games',
    fields: [
      { name: 'playerId' },
      { name: 'currency' },
      { name: 'jurisdiction' },
      { name: 'balanceSymbol' },
      { name: 'launcherUrl', help: 'The page that creates launch links' },
      { name: 'multiGameUrl', help: fullUrl('A lobby URL usually works once.') },
    ],
  },
  single: {
    about: 'One game on each tile, no sub games',
    fields: [
      { name: 'singlePlayerId' },
      { name: 'singleCurrency', options: ['USD', 'GBP', 'EUR'] },
      { name: 'singleCountry' },
      { name: 'singleGameId' },
      { name: 'singleOperatorId' },
      { name: 'singleDevice', options: ['desktop', 'mobile'] },
      { name: 'singleMinStake', help: 'Expected in GAME RULES, for every market' },
      { name: 'singleMaxStake', help: 'Expected in GAME RULES, for every market' },
      {
        name: 'singleDefaultStake',
        help: 'Expected in GAME RULES and on the bet slip. RTP is in test-data/game-rules.json',
      },
      { name: 'walletUrl', help: 'The page that creates players and launch links' },
      { name: 'singleGameUrl', help: fullUrl('') },
    ],
  },
};

export const launchChoices = launchTypes.map((type) => ({
  type,
  name: `${launchNames[type]} Launch`,
  about: launchForms[type].about,
}));

/** The launch type that a setting belongs to, or nothing if every type uses it. */
export const launchOfSetting = (name: string): LaunchType | undefined =>
  launchTypes.find((type) => launchForms[type].fields.some((field) => field.name === name));
