const cloudinary = require("cloudinary").v2;

function isConfigured() {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET,
  );
}

function configure() {
  if (!isConfigured()) {
    throw new Error("Secure file storage is not configured.");
  }
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

function uploadPrivateDocument(buffer, filename) {
  configure();
  const extension = filename.split(".").pop().toLowerCase();
  const format = extension === "jpeg" ? "jpg" : extension;

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        resource_type: "raw",
        type: "authenticated",
        folder: "apex/coach-applications",
        format,
        use_filename: false,
        unique_filename: true,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({
          public_id: result.public_id,
          secure_url: result.secure_url,
          format: result.format,
        });
      },
    );
    stream.end(buffer);
  });
}

async function deletePrivateDocument(publicId) {
  configure();
  return cloudinary.uploader.destroy(publicId, {
    resource_type: "raw",
    type: "authenticated",
    invalidate: true,
  });
}

module.exports = {
  isConfigured,
  uploadPrivateDocument,
  deletePrivateDocument,
};
