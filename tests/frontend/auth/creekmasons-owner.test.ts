import { describe, expect, it } from "vitest";

import {
  CREEKMASONS_OWNER_NAMESPACE,
  creekmasonsOwnerId,
} from "../../../src/auth/creekmasons-owner";
// The same file pins the API's derivation (tests/auth/test_clerk_owner_id.py).
import fixture from "../../fixtures/owner-id/clerk-v1.json";

interface Fixture {
  readonly namespace: string;
  readonly cases: readonly {
    readonly issuer: string;
    readonly subject: string;
    readonly owner: string;
  }[];
}

const FIXTURE: Fixture = fixture;

describe("the owner of a Creekmasons account (ADR-0018)", () => {
  it("uses the namespace the API uses", () => {
    expect(CREEKMASONS_OWNER_NAMESPACE).toBe(FIXTURE.namespace);
  });

  it.each(FIXTURE.cases)(
    "derives $owner for $subject at $issuer",
    async ({ issuer, subject, owner }) => {
      await expect(creekmasonsOwnerId(issuer, subject)).resolves.toBe(owner);
    },
  );

  it("is a version 5, RFC 4122 UUID", async () => {
    const owner = await creekmasonsOwnerId(
      "https://clerk.example.test",
      "user_x",
    );
    expect(owner).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
