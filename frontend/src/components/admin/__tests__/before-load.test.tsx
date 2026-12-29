import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ImportAdmin } from "../ImportAdmin";
import { PersonMerge } from "../PersonMerge";
import { SuppressionAdmin } from "../SuppressionAdmin";
import UpdateReview from "../UpdateReview";

// "Nothing is hidden" beside a failed load would tell an admin that a hide was lost.
it.each([["import", ImportAdmin], ["merge", PersonMerge], ["hidden facts", SuppressionAdmin], ["updates", UpdateReview]])("%s: says nothing is there only after it has looked", (_n, Screen) => {
  expect(renderToStaticMarkup(<Screen />)).not.toMatch(/Nothing is hidden|No imports yet|No merges yet|Nothing waiting|\(0\)/);
});
