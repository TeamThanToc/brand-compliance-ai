// Owner: Leader (Ownership.md). The prototype's fake server as one DataAccessClient. Each module's
// src/modules/<m>/api.ts picks its slice from here until its vertical slice talks to the real API.
import type { DataAccessClient } from "@bcai/fixtures/data-access";
import { adminMock } from "./admin";
import { assetsMock } from "./assets";
import { authMock } from "./auth";
import { campaignsMock } from "./campaigns";
import { historyMock } from "./history";
import { notificationsMock } from "./notifications";
import { releaseMock } from "./release";
import { reviewMock } from "./review";
import { rulesMock } from "./rules";
import { scoringMock } from "./scoring";

export const mockClient: DataAccessClient = {
  ...authMock,
  ...campaignsMock,
  ...assetsMock,
  ...scoringMock,
  ...reviewMock,
  ...releaseMock,
  ...historyMock,
  ...notificationsMock,
  ...rulesMock,
  ...adminMock,
};

export { demo, type Persona, type ScoringOutcome } from "./demo";
export { getFile, putFile } from "./files";
