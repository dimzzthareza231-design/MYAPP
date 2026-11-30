import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMedicalTranscript, generateSOAPFromParsing } from '../src/utils/medicalParser.ts';

test('mendeteksi diagnosis ICD-10 dari transkrip', () => {
  const r = parseMedicalTranscript('Pasien mengeluh pusing, riwayat hipertensi dan diabetes.');
  const codes = r.diagnosis_suggestion.map((d: { code: string }) => d.code);
  assert.ok(codes.includes('I10'));
  assert.ok(codes.includes('E11.9'));
});

test('mengambil dosis obat bila disebutkan', () => {
  const r = parseMedicalTranscript('Diberikan paracetamol 500 mg.');
  assert.deepEqual(r.obat_suggestion[0], { nama: 'paracetamol', dosis: '500 mg' });
});

test('keluhan kosong menghasilkan "Tidak terdeteksi"', () => {
  const r = parseMedicalTranscript('Kontrol rutin.');
  assert.equal(r.keluhan_utama, 'Tidak terdeteksi');
  assert.equal(r.diagnosis_suggestion.length, 0);
});

test('SOAP disusun dari hasil parsing', () => {
  const soap = generateSOAPFromParsing(parseMedicalTranscript('Pasien demam, suspek tipes.'));
  assert.equal(soap.assessment.diagnosis_primer?.code, 'A01.0');
  assert.match(soap.subjective.keluhan_utama, /demam/);
});
