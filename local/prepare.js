/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { z } from "zod";
import { getBaselodeToolUiSchemaContract } from "baselode/tool-ui/contractCore.js";
import { viewSettings } from "../view-settings.js";

export { prepare } from "../prepare.js";
export { downloadLimit } from "../attachment.js";

export const inputs = viewSettings(getBaselodeToolUiSchemaContract);
export function settings(kind, raw) {
  if (!Object.hasOwn(inputs, kind))
    throw Error("Choose a view from " + Object.keys(inputs).join(", "));
  return { kind, ...z.strictObject(inputs[kind]).parse(raw) };
}
