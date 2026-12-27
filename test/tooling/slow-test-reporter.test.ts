import { describe, expect, it, vi } from 'vitest';
import SlowTestReporter, {
  type SlowTestReporterOptions,
} from '../reporters/slow-test-reporter';

function fakeModule(
  name: string,
  tests: Record<string, number>,
  importMs = 0
): Parameters<SlowTestReporter['onTestRunEnd']>[0][number] {
  const durations = Object.values(tests);
  return {
    moduleId: `${process.env.GITHUB_WORKSPACE ?? process.cwd()}/test/${name}`,
    children: {
      allTests: () =>
        Object.entries(tests).map(([fullName, duration]) => ({
          fullName,
          diagnostic: () => ({ duration }),
        })),
    },
    diagnostic: () => ({
      environmentSetupDuration: 0,
      prepareDuration: 0,
      collectDuration: importMs,
      setupDuration: 0,
      duration: durations.reduce((sum, ms) => sum + ms, 0),
    }),
  };
}

function run(
  modules: Parameters<SlowTestReporter['onTestRunEnd']>[0],
  options: Partial<SlowTestReporterOptions> = {},
  wallMs = 0
): string {
  let output = '';
  const reporter = new SlowTestReporter({
    testMs: 100,
    fileMs: 1_000,
    annotate: true,
    write: (text) => {
      output += text;
    },
    ...options,
  });
  vi.useFakeTimers();
  try {
    reporter.onTestRunStart();
    vi.advanceTimersByTime(wallMs);
    reporter.onTestRunEnd(modules);
  } finally {
    vi.useRealTimers();
  }
  return output;
}

describe('SlowTestReporter', () => {
  it('reports a slow test and leaves a fast one out', () => {
    const output = run([
      fakeModule('a.test.ts', { 'planted slow': 500, 'quick one': 5 }),
    ]);
    expect(output).toContain(
      '::warning file=test/a.test.ts::Slow test 0.5s (limit 0.1s): test/a.test.ts > planted slow'
    );
    expect(output).not.toContain('quick one');
    expect(output).not.toContain('Slow file');
  });

  it('counts import time toward a slow file', () => {
    const output = run([fakeModule('b.test.ts', { quick: 5 }, 2_000)]);
    expect(output).toContain('Slow file 2.0s');
    expect(output).toContain('import 2.0s');
    expect(output).not.toContain('Slow test');
  });

  it('reports a run over the total budget', () => {
    const output = run([], { totalMs: 10_000 }, 12_000);
    expect(output).toContain(
      '::warning::Test run took 12.0s, over the 10.0s budget'
    );
  });

  it('prints only the summary for a normal run', () => {
    const output = run(
      [fakeModule('c.test.ts', { quick: 5 })],
      { totalMs: 10_000 },
      9_000
    );
    expect(output).toContain('Timing: 1 files, 1 tests, 9.0s wall');
    expect(output).not.toContain('::warning');
    expect(output).not.toContain('Slow');
  });

  it('caps annotations and keeps the budget warning', () => {
    const slow = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`slow ${index}`, 200])
    );
    const output = run(
      [fakeModule('d.test.ts', slow)],
      { totalMs: 1_000, maxAnnotations: 4 },
      2_000
    );
    const annotations = output.match(/^::warning.*$/gm) ?? [];
    expect(annotations).toHaveLength(4);
    expect(annotations[0]).toContain('over the 1.0s budget');
    expect(annotations[3]).toBe(
      '::warning::19 more timing warnings are in the test log'
    );
  });

  it('writes no annotations outside GitHub Actions', () => {
    const output = run([fakeModule('e.test.ts', { slow: 500 })], {
      annotate: false,
    });
    expect(output).toContain('Slow test');
    expect(output).not.toContain('::warning');
  });

  it('leaves the exit code alone when everything is over its limit', () => {
    const before = process.exitCode;
    run([fakeModule('f.test.ts', { slow: 500 }, 5_000)], { totalMs: 1 }, 5_000);
    expect(process.exitCode).toBe(before);
  });
});
