const fetch = require('node-fetch');
const FormData = require('form-data');

async function uploadBuffer(buffer, filename = 'file.bin') {
  try {
    const form = new FormData();
    form.append('file', buffer, filename);

    const response = await fetch(process.env.IPFS_API_URL || 'http://127.0.0.1:5001/api/v0/add', {
      method: 'POST',
      body: form,
      headers: {
        // Add authentication if required (e.g., for Infura or Pinata)
        // Example for Infura:
        // Authorization: `Basic ${Buffer.from(`${process.env.IPFS_PROJECT_ID}:${process.env.IPFS_PROJECT_SECRET}`).toString('base64')}`,
        // Example for Pinata:
        // 'pinata_api_key': process.env.PINATA_API_KEY,
        // 'pinata_api_secret': process.env.PINATA_API_SECRET
      },
      duplex: 'half' // Required for Node.js 18+ when sending a body
    });

    if (!response.ok) {
      throw new Error(`IPFS upload failed: ${response.statusText}`);
    }

    const result = await response.json();
    if (!result.Hash) {
      throw new Error('IPFS upload did not return a valid CID');
    }
    return result.Hash;
  } catch (error) {
    console.error('IPFS upload error:', error);
    throw error;
  }
}

module.exports = { uploadBuffer };