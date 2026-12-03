const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_APPLICATION_FILES = 2;

function hasAllowedFileSignature(file) {
  const { buffer, mimetype, originalname } = file;
  const extension = originalname.split(".").pop().toLowerCase();
  if (mimetype === "application/pdf" && extension === "pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (mimetype === "image/jpeg" && ["jpg", "jpeg"].includes(extension)) {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimetype === "image/png" && extension === "png") {
    return buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  }
  return false;
}

function safeFilename(filename) {
  const base = filename.split(/[\\/]/).pop();
  return base.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 120) || "application-file";
}

module.exports = {
  MAX_FILE_BYTES,
  MAX_APPLICATION_FILES,
  hasAllowedFileSignature,
  safeFilename,
};
