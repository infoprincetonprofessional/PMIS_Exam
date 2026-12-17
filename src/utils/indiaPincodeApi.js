export const INDIA_PINCODE_API_BASE = 'https://aniket-thapa.github.io/india-pincode-api';

/**
 * Error class for India Pincode API failures with machine-readable `code`.
 */
export class IndiaPincodeApiError extends Error {
  /**
   * @param {'INVALID_INPUT'|'NETWORK_ERROR'|'HTTP_ERROR'|'NOT_FOUND'|'EMPTY_RESULT'|'MALFORMED_RESPONSE'} code
   * @param {string} message
   * @param {{ status?: number, cause?: unknown }} [options]
   */
  constructor(code, message, options = {}) {
    super(message);
    this.name = 'IndiaPincodeApiError';
    this.code = code;
    this.status = options.status ?? null;
    if (options.cause !== undefined) {
      this.cause = options.cause;
    }
  }
}

/**
 * Converts a state or district name to the API's URL slug convention:
 * lowercase, non-alphanumeric runs replaced with hyphens, leading/trailing hyphens trimmed.
 * @param {string} value
 * @returns {string}
 */
export function toSlug(value) {
  if (typeof value !== 'string') {
    throw new IndiaPincodeApiError('INVALID_INPUT', 'State or district name must be a non-empty string.');
  }
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!slug) {
    throw new IndiaPincodeApiError('INVALID_INPUT', 'Please provide a valid state or district name.');
  }
  return slug;
}

/**
 * Validates that a PIN code is exactly 6 digits.
 * @param {string|number} pincode
 * @returns {string}
 */
export function validatePincode(pincode) {
  const cleaned = String(pincode ?? '').trim();
  if (!/^\d{6}$/.test(cleaned)) {
    throw new IndiaPincodeApiError('INVALID_INPUT', 'PIN code must be exactly 6 digits.');
  }
  return cleaned;
}

export function buildStatesUrl(baseUrl = INDIA_PINCODE_API_BASE) {
  return `${baseUrl}/states.json`;
}

export function buildStateUrl(state, baseUrl = INDIA_PINCODE_API_BASE) {
  const stateSlug = encodeURIComponent(toSlug(state));
  return `${baseUrl}/states/${stateSlug}.json`;
}

export function buildDistrictUrl(state, district, baseUrl = INDIA_PINCODE_API_BASE) {
  const stateSlug = encodeURIComponent(toSlug(state));
  const districtSlug = encodeURIComponent(toSlug(district));
  return `${baseUrl}/districts/${stateSlug}/${districtSlug}.json`;
}

export function buildPincodeUrl(pincode, baseUrl = INDIA_PINCODE_API_BASE) {
  const validPin = encodeURIComponent(validatePincode(pincode));
  return `${baseUrl}/pincodes/${validPin}.json`;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function toNullableCoord(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toOptionalString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Parses an office record while preserving exact API field names and safely handling
 * nullable coordinates and missing optional fields.
 * @param {unknown} raw
 * @param {{ expectPincode?: boolean }} [options]
 */
export function parseOfficeRecord(raw, { expectPincode = false } = {}) {
  if (!isPlainObject(raw)) {
    throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Invalid post office record received from server.');
  }

  const record = {
    officeName: toOptionalString(raw.officeName) ?? '',
    officeType: toOptionalString(raw.officeType),
    deliveryStatus: toOptionalString(raw.deliveryStatus),
    circleName: toOptionalString(raw.circleName),
    regionName: toOptionalString(raw.regionName),
    divisionName: toOptionalString(raw.divisionName),
    latitude: toNullableCoord(raw.latitude),
    longitude: toNullableCoord(raw.longitude),
    stateName: toOptionalString(raw.stateName),
    districtName: toOptionalString(raw.districtName)
  };

  if (expectPincode || raw.pincode !== undefined) {
    record.pincode = toOptionalString(raw.pincode);
  }

  return record;
}

/**
 * Parses GET /states.json (returns an array directly).
 * @param {unknown} data
 */
export function parseStatesResponse(data) {
  if (!Array.isArray(data)) {
    throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Unexpected states list format from India Pincode API.');
  }

  return data.map(item => {
    if (!isPlainObject(item) || typeof item.name !== 'string' || typeof item.slug !== 'string') {
      throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Invalid state entry in India Pincode API response.');
    }
    return {
      name: item.name,
      slug: item.slug,
      districtCount: typeof item.districtCount === 'number' ? item.districtCount : null,
      officeCount: typeof item.officeCount === 'number' ? item.officeCount : null
    };
  });
}

/**
 * Parses GET /states/{state-slug}.json (returns one state object).
 * @param {unknown} data
 */
export function parseStateResponse(data) {
  if (!isPlainObject(data) || typeof data.name !== 'string' || !Array.isArray(data.districts)) {
    throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Unexpected state details format from India Pincode API.');
  }

  return {
    name: data.name,
    slug: typeof data.slug === 'string' ? data.slug : toSlug(data.name),
    districtCount: typeof data.districtCount === 'number' ? data.districtCount : data.districts.length,
    districts: data.districts.map(d => {
      if (!isPlainObject(d) || typeof d.name !== 'string' || typeof d.slug !== 'string') {
        throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Invalid district entry in state response.');
      }
      return {
        name: d.name,
        slug: d.slug,
        officeCount: typeof d.officeCount === 'number' ? d.officeCount : null
      };
    })
  };
}

/**
 * Parses GET /districts/{state-slug}/{district-slug}.json (returns one district object).
 * District office records include `pincode`.
 * @param {unknown} data
 */
export function parseDistrictResponse(data) {
  if (!isPlainObject(data) || typeof data.state !== 'string' || typeof data.district !== 'string' || !Array.isArray(data.offices)) {
    throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Unexpected district details format from India Pincode API.');
  }

  return {
    state: data.state,
    stateSlug: typeof data.stateSlug === 'string' ? data.stateSlug : toSlug(data.state),
    district: data.district,
    districtSlug: typeof data.districtSlug === 'string' ? data.districtSlug : toSlug(data.district),
    offices: data.offices.map(office => parseOfficeRecord(office, { expectPincode: true }))
  };
}

/**
 * Parses GET /pincodes/{6-digit-pincode}.json (returns one pincode result object).
 * Pincode lookup office records do not include `pincode`.
 * @param {unknown} data
 */
export function parsePincodeResponse(data) {
  if (!isPlainObject(data) || typeof data.state !== 'string' || typeof data.district !== 'string' || !Array.isArray(data.offices)) {
    throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Unexpected PIN code response format from India Pincode API.');
  }

  return {
    state: data.state,
    district: data.district,
    offices: data.offices.map(office => parseOfficeRecord(office, { expectPincode: false }))
  };
}

async function requestJson(url, { fetchImpl = fetch, signal, timeoutMs = 8000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();

  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let response;
  try {
    response = await fetchImpl(url, { signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError' && signal?.aborted) {
      throw err;
    }
    if (err?.name === 'AbortError') {
      throw new IndiaPincodeApiError('NETWORK_ERROR', 'PIN code lookup timed out. Please try again.', { cause: err });
    }
    throw new IndiaPincodeApiError('NETWORK_ERROR', 'Network error while contacting India Pincode API.', { cause: err });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
  }

  if (!response.ok) {
    if (response.status === 404) {
      throw new IndiaPincodeApiError('NOT_FOUND', 'No postal details found for the provided input.', { status: 404 });
    }
    throw new IndiaPincodeApiError(
      'HTTP_ERROR',
      `India Pincode API returned an error (${response.status}).`,
      { status: response.status }
    );
  }

  try {
    return await response.json();
  } catch (err) {
    throw new IndiaPincodeApiError('MALFORMED_RESPONSE', 'Failed to parse response from India Pincode API.', { cause: err });
  }
}

export async function fetchStates(options = {}) {
  const url = buildStatesUrl(options.baseUrl);
  const data = await requestJson(url, options);
  return parseStatesResponse(data);
}

export async function fetchStateDistricts(state, options = {}) {
  const url = buildStateUrl(state, options.baseUrl);
  const data = await requestJson(url, options);
  return parseStateResponse(data);
}

export async function fetchDistrictOffices(state, district, options = {}) {
  const url = buildDistrictUrl(state, district, options.baseUrl);
  const data = await requestJson(url, options);
  return parseDistrictResponse(data);
}

export async function fetchPincodeDetails(pincode, options = {}) {
  const url = buildPincodeUrl(pincode, options.baseUrl);
  const data = await requestJson(url, options);
  return parsePincodeResponse(data);
}

