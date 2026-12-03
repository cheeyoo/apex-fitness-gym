const MAX_PROOF_BYTES = 5 * 1024 * 1024;

function isStudent(plan) {
  return [true, 1, "1", "true"].includes(plan.student_only);
}

function validateStudentProof(proof) {
  const invalid = () =>
    Object.assign(
      new Error(
        "Upload a valid student ID, COR, COE, or other proof as a JPG, PNG, or PDF up to 5 MB.",
      ),
      { status: 400 },
    );
  if (
    !proof ||
    typeof proof.data !== "string" ||
    typeof proof.name !== "string"
  )
    throw invalid();
  if (
    proof.data.length > Math.ceil(MAX_PROOF_BYTES / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(proof.data)
  )
    throw invalid();
  const data = Buffer.from(proof.data, "base64");
  if (
    !data.length ||
    data.length > MAX_PROOF_BYTES ||
    data.toString("base64") !== proof.data
  )
    throw invalid();
  const signatures = {
    "image/jpeg":
      data.length > 3 &&
      data.subarray(0, 3).equals(Buffer.from([255, 216, 255])),
    "image/png":
      data.length > 8 &&
      data
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "application/pdf":
      data.length > 5 && data.subarray(0, 5).toString() === "%PDF-",
  };
  if (!signatures[proof.type]) throw invalid();
  const name = proof.name
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, "_")
    .slice(0, 160)
    .trim();
  if (!name) throw invalid();
  return { name, type: proof.type, data };
}

module.exports = { MAX_PROOF_BYTES, isStudent, validateStudentProof };
