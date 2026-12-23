"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.bucketName = exports.s3 = void 0;
exports.ensureBucket = ensureBucket;
exports.publicUrl = publicUrl;
exports.uploadBuffer = uploadBuffer;
const client_s3_1 = require("@aws-sdk/client-s3");
const env_1 = require("../config/env");
const uuid_1 = require("uuid");
const path_1 = __importDefault(require("path"));
const cfg = env_1.env.minio;
exports.s3 = new client_s3_1.S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
    forcePathStyle: true,
});
exports.bucketName = cfg.bucket;
let bucketReady = false;
async function ensureBucket() {
    if (bucketReady)
        return;
    try {
        await exports.s3.send(new client_s3_1.HeadBucketCommand({ Bucket: exports.bucketName }));
    }
    catch {
        try {
            await exports.s3.send(new client_s3_1.CreateBucketCommand({ Bucket: exports.bucketName }));
        }
        catch (e) {
            // ignore if already exists
        }
    }
    // make bucket publicly readable
    try {
        const policy = {
            Version: '2012-10-17',
            Statement: [
                {
                    Effect: 'Allow',
                    Principal: '*',
                    Action: ['s3:GetObject'],
                    Resource: [`arn:aws:s3:::${exports.bucketName}/*`],
                },
            ],
        };
        await exports.s3.send(new client_s3_1.PutBucketPolicyCommand({ Bucket: exports.bucketName, Policy: JSON.stringify(policy) }));
    }
    catch {
        // policy may not be supported; ignore
    }
    bucketReady = true;
}
function publicUrl(key) {
    const base = cfg.publicUrl.replace(/\/$/, '').replace(/:443$/, '').replace(/:80$/, '');
    return `${base}/${exports.bucketName}/${key}`;
}
async function uploadBuffer(buffer, originalName, mimeType) {
    await ensureBucket();
    const ext = path_1.default.extname(originalName || '').toLowerCase() || '.jpg';
    const key = `${(0, uuid_1.v4)()}${ext}`;
    await exports.s3.send(new client_s3_1.PutObjectCommand({
        Bucket: exports.bucketName,
        Key: key,
        Body: buffer,
        ContentType: mimeType,
        ACL: 'public-read',
    }));
    return { key, url: publicUrl(key) };
}
