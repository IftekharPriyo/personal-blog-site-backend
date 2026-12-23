const { randomUUID } = require("node:crypto");
const { PutObjectCommand } = require("@aws-sdk/client-s3");
const { createPresignedPost } = require("@aws-sdk/s3-presigned-post");
const { z } = require("zod");

const {
  S3ConfigurationError,
  getS3Client,
  getS3Config,
  getS3PublicUrl,
} = require("../config/s3");

const IMAGE_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/** Keep in step with the multer limit in uploadRoutes.js. */
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const UPLOAD_FORM_EXPIRES_SECONDS = 5 * 60;

const IMAGE_UPLOAD_CONFIG = {
  cover: {
    missingFileMessage: "Cover image file is required",
    sourcePrefix: "incoming/covers",
    targetPrefix: "articles/covers",
    uploadPurpose: "article-cover",
    successMessage: "Cover image uploaded successfully",
  },
  article: {
    missingFileMessage: "Article image file is required",
    sourcePrefix: "incoming/articles",
    targetPrefix: "articles/content",
    uploadPurpose: "article-content",
    successMessage: "Article image uploaded successfully",
  },
};

async function uploadImage(req, res, next, config) {
  if (!req.file) {
    return res.status(400).json({ message: config.missingFileMessage });
  }

  const extension = IMAGE_EXTENSIONS[req.file.mimetype];
  if (!extension) {
    return res.status(400).json({
      message: "Only JPG, PNG, and WEBP images are supported",
    });
  }

  const { sourceKey, key } = getUploadKeys(config, req.file.mimetype);

  try {
    const { bucket } = getS3Config();
    const client = getS3Client();

    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: sourceKey,
        Body: req.file.buffer,
        ContentType: req.file.mimetype,
        Metadata: {
          "target-key": key,
          "upload-purpose": config.uploadPurpose,
        },
      }),
    );

    return res.status(201).json({
      message: config.successMessage,
      url: getS3PublicUrl(key),
      key,
      sourceKey,
    });
  } catch (error) {
    if (error instanceof S3ConfigurationError) {
      return res.status(503).json({ message: error.message });
    }

    return next(error);
  }
}

function getUploadKeys(config, contentType) {
  const imageId = randomUUID();
  return {
    sourceKey: `${config.sourcePrefix}/${imageId}.${IMAGE_EXTENSIONS[contentType]}`,
    key: `${config.targetPrefix}/${imageId}.webp`,
  };
}

const uploadFormSchema = z.object({
  purpose: z.enum(["cover", "article"]),
  contentType: z.enum(Object.keys(IMAGE_EXTENSIONS), {
    error: "Only JPG, PNG, and WEBP images are supported",
  }),
  size: z
    .number()
    .int()
    .positive("The image is empty")
    .max(MAX_IMAGE_SIZE_BYTES, "Image must be 5MB or smaller"),
});

/**
 * Returns a short-lived form that lets the browser upload one image straight to
 * S3, so the file never passes through this API. S3 checks the size, type, key
 * and metadata against the signed policy. The image compressor Lambda then
 * picks it up from the incoming prefix, as with the older upload endpoints.
 */
async function createUploadForm(req, res, next) {
  const parsed = uploadFormSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ message: parsed.error.issues[0].message });
  }

  const { purpose, contentType } = parsed.data;
  const config = IMAGE_UPLOAD_CONFIG[purpose];
  const { sourceKey, key } = getUploadKeys(config, contentType);
  const metadata = {
    "x-amz-meta-target-key": key,
    "x-amz-meta-upload-purpose": config.uploadPurpose,
  };

  try {
    const { bucket } = getS3Config();
    const { url, fields } = await createPresignedPost(getS3Client(), {
      Bucket: bucket,
      Key: sourceKey,
      Conditions: [
        ["content-length-range", 1, MAX_IMAGE_SIZE_BYTES],
        ["eq", "$Content-Type", contentType],
        ...Object.entries(metadata).map(([field, value]) => ["eq", `$${field}`, value]),
      ],
      Fields: { "Content-Type": contentType, ...metadata },
      Expires: UPLOAD_FORM_EXPIRES_SECONDS,
    });

    return res.status(201).json({
      upload: { url, fields },
      url: getS3PublicUrl(key),
      key,
      sourceKey,
    });
  } catch (error) {
    if (error instanceof S3ConfigurationError) {
      return res.status(503).json({ message: error.message });
    }

    // The server has a bucket but no AWS credentials to sign with.
    if (error?.name === "CredentialsProviderError") {
      return res.status(503).json({ message: "S3 uploads are not configured" });
    }

    return next(error);
  }
}

function uploadCoverImage(req, res, next) {
  return uploadImage(req, res, next, IMAGE_UPLOAD_CONFIG.cover);
}

function uploadArticleImage(req, res, next) {
  return uploadImage(req, res, next, IMAGE_UPLOAD_CONFIG.article);
}

module.exports = {
  MAX_IMAGE_SIZE_BYTES,
  createUploadForm,
  uploadArticleImage,
  uploadCoverImage,
};
