// Turns the steps that Playwright records into sentences that a QA can follow.

export interface ShownStep {
  title: string;
  seconds: number;
  failed: boolean;
  /** 0 for a main step, 1 for a part of it, and so on. */
  level?: number;
}

/** The parts of a Playwright step that are used here. */
export interface RawStep {
  category: string;
  title: string;
  duration: number;
  error?: unknown;
  params?: Record<string, unknown>;
  steps: RawStep[];
}

const maxSteps = 300;

/** The described name of an item, or the words in its selector. */
function nameOf(locator: unknown): string {
  const text = String(locator ?? '');
  // Words that a player can see. Selectors mean nothing to a QA.
  const quoted = [
    ...text.matchAll(/(?:name: |getBy(?:Text|Label|Placeholder|Title|AltText)\()'([^']+)'/g),
  ].map((match) => match[1]);
  return /^[\w ]+$/.test(text) ? text : quoted.length ? `"${quoted.at(-1)}"` : 'the item';
}

function describeCheck({ title, params = {} }: RawStep): string {
  const kind = /^Expect "(?:soft |poll )?(?:not )?(\w+)"/.exec(title)?.[1];
  // The script gave its own message.
  if (!kind) return `Check: ${title}`;
  const not = /"(?:soft |poll )?not /.test(title);
  const item = nameOf(params.locator);
  if (kind === 'toPass') return 'Repeat the checks until they pass';
  if (kind === 'toBeVisible') return `Check that ${item} ${not ? 'is not' : 'is'} shown`;
  if (kind === 'toBeHidden') return `Check that ${item} ${not ? 'is' : 'is not'} shown`;
  if (kind === 'toHaveCount') return `Check the number of items: ${item}`;
  if (/Text$/.test(kind)) return `Check the text of ${item}`;
  if (params.locator) return `Check ${item}`;
  const wanted = params.expected === undefined ? '' : JSON.stringify(params.expected);
  if (!wanted || wanted.length > 80) return 'Check the values';
  return `Check that the value ${not ? 'is not' : 'is'} ${wanted}`;
}

function describeAction({ title, params = {} }: RawStep): string | undefined {
  if (!/^(Click|Double click|Fill|Navigate|Select option|Check|Uncheck|Press|Type)/.test(title)) {
    return undefined;
  }
  return params.locator ? `${title} ${nameOf(params.locator)}` : title;
}

export function readSteps(raw: RawStep[]): ShownStep[] {
  const shown: ShownStep[] = [];
  const add = (step: RawStep, title: string, level: number) => {
    const next = { title, seconds: step.duration / 1000, failed: !!step.error, level };
    shown.push(next);
  };
  const visit = (steps: RawStep[], level: number, inHook: boolean) => {
    for (const step of steps) {
      if (step.category === 'test.step') {
        add(step, step.title, level);
        visit(step.steps, level + 1, inHook);
      } else if (step.category === 'expect') {
        add(step, describeCheck(step), level);
      } else if (step.category === 'hook' || step.category === 'fixture') {
        visit(step.steps, level, true);
      } else if (step.error || (!level && !inHook)) {
        // Clicks inside a named step are left out, unless one of them failed.
        const title = describeAction(step) ?? (step.error ? step.title : undefined);
        if (title) add(step, title, level);
      }
    }
  };
  visit(raw, 0, false);
  return shown.slice(0, maxSteps);
}

/** The step where the test stopped: the last failed one, and its smallest part. */
export const stoppedAt = (steps: ShownStep[]): number => steps.findLastIndex((step) => step.failed);
