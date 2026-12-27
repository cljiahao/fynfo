// Warns about slow tests, slow files and a slow run. It only writes output: it
// never throws or sets an exit code. It uses only reporter API shared by
// Vitest 3.2 and 4, and imports nothing outside Node, so it can be copied as is.
import { availableParallelism } from 'node:os';
import { relative } from 'node:path';

export interface SlowTestReporterOptions {
  testMs: number;
  /** Whole-file time, including environment and imports. */
  fileMs: number;
  /** Wall time of the run; omit to skip the check. */
  totalMs?: number;
  /** GitHub shows only the first 10 warning annotations of a step. */
  maxAnnotations?: number;
  annotate?: boolean;
  write?: (text: string) => void;
}

interface TestCaseLike {
  fullName: string;
  diagnostic(): { duration: number } | undefined;
}

interface TestModuleLike {
  moduleId: string;
  children: { allTests(): Iterable<TestCaseLike> };
  diagnostic(): {
    environmentSetupDuration: number;
    prepareDuration: number;
    collectDuration: number;
    setupDuration: number;
    duration: number;
  };
}

interface Finding {
  ms: number;
  message: string;
  file?: string;
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

// Workflow commands are line based, so these characters must be encoded.
const escapeData = (text: string) =>
  text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
const escapeProperty = (text: string) =>
  escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C');

export default class SlowTestReporter {
  private startedAt = Date.now();

  constructor(private readonly options: SlowTestReporterOptions) {}

  onTestRunStart(): void {
    this.startedAt = Date.now();
  }

  onTestRunEnd(testModules: ReadonlyArray<TestModuleLike>): void {
    const { testMs, fileMs, totalMs } = this.options;
    const wallMs = Date.now() - this.startedAt;
    const base = process.env.GITHUB_WORKSPACE ?? process.cwd();
    const tests: Finding[] = [];
    const files: Finding[] = [];
    let testCount = 0;
    let slowestTestMs = 0;
    let slowestFileMs = 0;

    for (const testModule of testModules) {
      const file = relative(base, testModule.moduleId).replaceAll('\\', '/');
      const timing = testModule.diagnostic();
      const total =
        timing.environmentSetupDuration +
        timing.prepareDuration +
        timing.collectDuration +
        timing.setupDuration +
        timing.duration;
      slowestFileMs = Math.max(slowestFileMs, total);
      if (total > fileMs) {
        files.push({
          ms: total,
          file,
          message: `Slow file ${seconds(total)} (limit ${seconds(fileMs)}; environment ${seconds(timing.environmentSetupDuration)}, import ${seconds(timing.collectDuration)}, tests ${seconds(timing.duration)}): ${file}`,
        });
      }
      for (const testCase of testModule.children.allTests()) {
        testCount += 1;
        const duration = testCase.diagnostic()?.duration ?? 0;
        slowestTestMs = Math.max(slowestTestMs, duration);
        if (duration > testMs) {
          tests.push({
            ms: duration,
            file,
            message: `Slow test ${seconds(duration)} (limit ${seconds(testMs)}): ${file} > ${testCase.fullName}`,
          });
        }
      }
    }

    const slowestFirst = (a: Finding, b: Finding) => b.ms - a.ms;
    const findings = [...tests.sort(slowestFirst), ...files.sort(slowestFirst)];
    // First in the list, so the annotation cap can never hide it.
    if (totalMs !== undefined && wallMs > totalMs) {
      findings.unshift({
        ms: wallMs,
        message: `Test run took ${seconds(wallMs)}, over the ${seconds(totalMs)} budget`,
      });
    }

    this.write(
      `\nTiming: ${testModules.length} files, ${testCount} tests, ${seconds(wallMs)} wall` +
        `${totalMs === undefined ? '' : ` (budget ${seconds(totalMs)})`}, ` +
        `slowest test ${seconds(slowestTestMs)}, slowest file ${seconds(slowestFileMs)}, ` +
        `${availableParallelism()} cores\n`
    );
    for (const { message } of findings) this.write(`  ${message}\n`);
    this.annotate(findings);
  }

  private annotate(findings: Finding[]): void {
    const {
      annotate = process.env.GITHUB_ACTIONS === 'true',
      maxAnnotations = 10,
    } = this.options;
    if (!annotate || findings.length === 0) return;
    // One slot is kept for the "more in the log" line when the list is cut.
    const shown =
      findings.length > maxAnnotations ? maxAnnotations - 1 : findings.length;
    for (const { message, file } of findings.slice(0, shown)) {
      const property = file ? ` file=${escapeProperty(file)}` : '';
      this.write(`::warning${property}::${escapeData(message)}\n`);
    }
    if (shown < findings.length) {
      this.write(
        `::warning::${findings.length - shown} more timing warnings are in the test log\n`
      );
    }
  }

  private write(text: string): void {
    (this.options.write ?? ((out) => process.stdout.write(out)))(text);
  }
}
