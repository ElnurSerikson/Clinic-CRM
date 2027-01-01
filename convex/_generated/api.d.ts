/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as appointments from "../appointments.js";
import type * as doctors from "../doctors.js";
import type * as documents from "../documents.js";
import type * as files from "../files.js";
import type * as finance from "../finance.js";
import type * as lib_model from "../lib/model.js";
import type * as lib_photo from "../lib/photo.js";
import type * as lib_schedule from "../lib/schedule.js";
import type * as lib_text from "../lib/text.js";
import type * as patients from "../patients.js";
import type * as seed from "../seed.js";
import type * as services from "../services.js";
import type * as staff from "../staff.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  appointments: typeof appointments;
  doctors: typeof doctors;
  documents: typeof documents;
  files: typeof files;
  finance: typeof finance;
  "lib/model": typeof lib_model;
  "lib/photo": typeof lib_photo;
  "lib/schedule": typeof lib_schedule;
  "lib/text": typeof lib_text;
  patients: typeof patients;
  seed: typeof seed;
  services: typeof services;
  staff: typeof staff;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
