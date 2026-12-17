import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INDIA_PINCODE_API_BASE,
  IndiaPincodeApiError,
  toSlug,
  validatePincode,
  buildStatesUrl,
  buildStateUrl,
  buildDistrictUrl,
  buildPincodeUrl,
  parseStatesResponse,
  parseStateResponse,
  parseDistrictResponse,
  parsePincodeResponse,
  fetchStates,
  fetchStateDistricts,
  fetchDistrictOffices,
  fetchPincodeDetails
} from './indiaPincodeApi.js';
import { lookupPincodeLocation } from './indiaLocationData.js';

function createMockFetch({ ok = true, status = 200, jsonData, jsonError, networkError } = {}) {
  return async () => {
    if (networkError) {
      throw networkError;
    }
    return {
      ok,
      status,
      async json() {
        if (jsonError) throw jsonError;
        return jsonData;
      }
    };
  };
}

test('toSlug follows API slug convention and validates input', () => {
  assert.equal(toSlug('ANDAMAN AND NICOBAR ISLANDS'), 'andaman-and-nicobar-islands');
  assert.equal(toSlug('  Dadra & Nagar Haveli!  '), 'dadra-nagar-haveli');
  assert.throws(() => toSlug(''), { name: 'IndiaPincodeApiError', code: 'INVALID_INPUT' });
  assert.throws(() => toSlug('---'), { name: 'IndiaPincodeApiError', code: 'INVALID_INPUT' });
  assert.throws(() => toSlug(null), { name: 'IndiaPincodeApiError', code: 'INVALID_INPUT' });
});

test('validatePincode accepts 6 digits and rejects invalid inputs', () => {
  assert.equal(validatePincode(' 342001 '), '342001');
  assert.equal(validatePincode(560032), '560032');
  assert.throws(() => validatePincode('34200'), { code: 'INVALID_INPUT' });
  assert.throws(() => validatePincode('3420012'), { code: 'INVALID_INPUT' });
  assert.throws(() => validatePincode('34200a'), { code: 'INVALID_INPUT' });
  assert.throws(() => validatePincode(''), { code: 'INVALID_INPUT' });
});

test('URL builders construct properly encoded endpoint URLs', () => {
  assert.equal(buildStatesUrl(), `${INDIA_PINCODE_API_BASE}/states.json`);
  assert.equal(buildStateUrl('Rajasthan'), `${INDIA_PINCODE_API_BASE}/states/rajasthan.json`);
  assert.equal(
    buildDistrictUrl('Jammu & Kashmir', 'South West Delhi'),
    `${INDIA_PINCODE_API_BASE}/districts/jammu-kashmir/south-west-delhi.json`
  );
  assert.equal(buildPincodeUrl('342001'), `${INDIA_PINCODE_API_BASE}/pincodes/342001.json`);
});

test('parseStatesResponse parses array response and rejects non-array', () => {
  const parsed = parseStatesResponse([
    {
      name: 'ANDAMAN AND NICOBAR ISLANDS',
      slug: 'andaman-and-nicobar-islands',
      districtCount: 3,
      officeCount: 100
    }
  ]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].slug, 'andaman-and-nicobar-islands');
  assert.throws(() => parseStatesResponse({}), { code: 'MALFORMED_RESPONSE' });
});

test('parseStateResponse parses state object with districts', () => {
  const parsed = parseStateResponse({
    name: 'RAJASTHAN',
    slug: 'rajasthan',
    districtCount: 33,
    districts: [{ name: 'AJMER', slug: 'ajmer', officeCount: 401 }]
  });
  assert.equal(parsed.name, 'RAJASTHAN');
  assert.equal(parsed.districts[0].name, 'AJMER');
  assert.throws(() => parseStateResponse([]), { code: 'MALFORMED_RESPONSE' });
});

test('parseDistrictResponse preserves office fields, pincode, null coordinates, and missing optionals', () => {
  const parsed = parseDistrictResponse({
    state: 'RAJASTHAN',
    stateSlug: 'rajasthan',
    district: 'JODHPUR',
    districtSlug: 'jodhpur',
    offices: [
      {
        officeName: 'Utwaliya BO',
        latitude: null,
        longitude: null,
        pincode: '342314'
      }
    ]
  });
  assert.equal(parsed.district, 'JODHPUR');
  assert.equal(parsed.offices[0].officeName, 'Utwaliya BO');
  assert.equal(parsed.offices[0].pincode, '342314');
  assert.equal(parsed.offices[0].latitude, null);
  assert.equal(parsed.offices[0].longitude, null);
  assert.equal(parsed.offices[0].officeType, null);
});

test('parsePincodeResponse handles offices without pincode and empty offices array', () => {
  const parsed = parsePincodeResponse({
    state: 'RAJASTHAN',
    district: 'JODHPUR',
    offices: [
      {
        officeName: 'Jodhpur HO',
        officeType: 'HO',
        deliveryStatus: 'Delivery',
        circleName: 'Rajasthan Circle',
        regionName: 'Jodhpur Region',
        divisionName: 'Jodhpur Division',
        latitude: 26.273048,
        longitude: 73.0233764,
        stateName: 'RAJASTHAN',
        districtName: 'JODHPUR'
      }
    ]
  });
  assert.equal(parsed.offices[0].officeName, 'Jodhpur HO');
  assert.equal('pincode' in parsed.offices[0], false);
  assert.equal(parsed.offices[0].latitude, 26.273048);

  const empty = parsePincodeResponse({ state: 'RAJASTHAN', district: 'JODHPUR', offices: [] });
  assert.deepEqual(empty.offices, []);
});

test('fetch helpers handle non-2xx, network errors, and malformed JSON', async () => {
  await assert.rejects(
    () => fetchPincodeDetails('999999', { fetchImpl: createMockFetch({ ok: false, status: 404 }) }),
    err => err instanceof IndiaPincodeApiError && err.code === 'NOT_FOUND' && err.status === 404
  );

  await assert.rejects(
    () => fetchStates({ fetchImpl: createMockFetch({ ok: false, status: 500 }) }),
    err => err instanceof IndiaPincodeApiError && err.code === 'HTTP_ERROR' && err.status === 500
  );

  await assert.rejects(
    () => fetchStateDistricts('rajasthan', { fetchImpl: createMockFetch({ networkError: new TypeError('Failed to fetch') }) }),
    err => err instanceof IndiaPincodeApiError && err.code === 'NETWORK_ERROR'
  );

  await assert.rejects(
    () => fetchDistrictOffices('rajasthan', 'jodhpur', { fetchImpl: createMockFetch({ jsonError: new SyntaxError('Bad JSON') }) }),
    err => err instanceof IndiaPincodeApiError && err.code === 'MALFORMED_RESPONSE'
  );
});

test('lookupPincodeLocation distinguishes success, empty, and error states', async () => {
  const success = await lookupPincodeLocation('342001', {
    fetchImpl: createMockFetch({
      jsonData: {
        state: 'RAJASTHAN',
        district: 'JODHPUR',
        offices: [{ officeName: 'Jodhpur HO', latitude: null, longitude: null }]
      }
    })
  });
  assert.equal(success.status, 'success');
  assert.equal(success.state, 'Rajasthan');
  assert.equal(success.city, 'Jodhpur');
  assert.equal(success.officeName, 'Jodhpur HO');

  const empty = await lookupPincodeLocation('999999', {
    fetchImpl: createMockFetch({ ok: false, status: 404 })
  });
  assert.equal(empty.status, 'empty');

  const emptyOffices = await lookupPincodeLocation('342001', {
    fetchImpl: createMockFetch({
      jsonData: { state: 'RAJASTHAN', district: 'JODHPUR', offices: [] }
    })
  });
  assert.equal(emptyOffices.status, 'empty');

  const error = await lookupPincodeLocation('342001', {
    fetchImpl: createMockFetch({ networkError: new TypeError('Offline') })
  });
  assert.equal(error.status, 'error');
  assert.ok(error.error);
});

