import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { scrubController } from "../TimeTravelScrubber";

function setup(ready = () => true) {
  let scrubDate: string | null = null;
  const commits: string[] = [];
  const ctl = scrubController({
    getScrubDate: () => scrubDate,
    setScrub: (d) => { scrubDate = d; },
    commitScrub: (d) => { commits.push(d); },
    isReady: ready,
  });
  return { ctl, commits, scrub: () => scrubDate };
}

describe("scrubController (Story 3.3 review)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("ignores moves until the canvas has drawn its first layout (Story 3.5, AC 7)", () => {
    let ready = false;
    const { ctl, commits, scrub } = setup(() => ready);
    ctl.move("1960-01-01");
    vi.advanceTimersByTime(1000);
    ctl.commit();
    expect([scrub(), commits]).toEqual([null, []]);
    ready = true;
    ctl.move("1960-01-01");
    vi.advanceTimersByTime(400);
    expect(commits).toEqual(["1960-01-01"]);
  });

  it("a change with no pointer held (keys, assistive tech) commits once changes settle", () => {
    const { ctl, commits } = setup();
    ctl.move("1960-01-01");
    vi.advanceTimersByTime(300);
    ctl.move("1970-01-01");
    vi.advanceTimersByTime(399);
    expect(commits).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(commits).toEqual(["1970-01-01"]);
  });

  it("a held pointer commits only on release", () => {
    const { ctl, commits } = setup();
    ctl.pointerDown();
    ctl.move("1980-01-01");
    vi.advanceTimersByTime(5000);
    expect(commits).toEqual([]);
    ctl.commit();
    expect(commits).toEqual(["1980-01-01"]);
  });

  it("a blur after the release does not load the same date again", () => {
    const { ctl, commits } = setup();
    ctl.pointerDown();
    ctl.move("1990-01-01");
    ctl.commit(); // pointerup
    ctl.commit(); // blur while the load is still in flight
    vi.advanceTimersByTime(5000);
    expect(commits).toEqual(["1990-01-01"]);
  });
});
