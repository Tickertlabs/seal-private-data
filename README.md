# Seal Private Data Example

A Sui blockchain application demonstrating encrypted private data storage using Seal encryption. This project allows users to store encrypted data on-chain that only they can decrypt, with the ability to transfer ownership without exposing the data.

## Features

- 🔐 **Encrypted Data Storage**: Store private data encrypted with Seal on Sui blockchain
- 🔑 **Owner-Only Decryption**: Only the owner of the data object can decrypt the stored data
- 📦 **Ownership Transfer**: Transfer encrypted data objects without exposing the data
- 🎨 **Modern UI**: Built with React, TypeScript, and Radix UI
- 🔒 **Secure**: Uses Seal encryption with threshold cryptography

## Project Structure

```
seal-private-data-example/
├── contracts/          # Move smart contracts
│   ├── sources/
│   │   └── private_data.move
│   └── Move.toml
└── frontend/          # React frontend application
    ├── src/
    │   ├── App.tsx
    │   ├── PrivateData.tsx
    │   ├── WalletStatus.tsx
    │   └── networkConfig.ts
    └── package.json
```

## Prerequisites

- [Node.js](https://nodejs.org/) (v18 or higher)
- [Sui CLI](https://docs.sui.io/build/install)
- A Sui wallet (Sui Wallet extension or similar)

## Installation

### 1. Clone the repository

```bash
git clone <repository-url>
cd seal-private-data-example
```

### 2. Install frontend dependencies

```bash
cd frontend
npm install
```

### 3. Build Move contracts

```bash
cd ../contracts
sui move build
```

## Configuration

### Frontend Environment Variables

Create a `.env` file in the `frontend` directory:

```env
VITE_PACKAGE_ID=your_package_id_here
```

Replace `your_package_id_here` with your deployed contract package ID.

## Deployment

### 1. Deploy the Move contract

```bash
cd contracts
sui client publish
```

Copy the published package ID from the output and set it in your frontend `.env` file.

## Running the Application

### Development Mode

```bash
cd frontend
npm run dev
```

The application will be available at `http://localhost:5173`

### Build for Production

```bash
cd frontend
npm run build
```

## Usage

1. **Connect Wallet**: Click the "Connect Wallet" button and connect your Sui wallet
2. **Create Private Data**: 
   - Enter your private data in the text area
   - Click "Create Private Data"
   - Sign the transaction in your wallet
3. **View Your Data**: Your encrypted data objects will appear in the list
4. **Decrypt Data**: 
   - Click "Decrypt Data" on any object
   - Sign the personal message for session key creation
   - Your decrypted data will be displayed

## How It Works

### Encryption Flow

1. User enters data to encrypt
2. A random nonce is generated
3. Encryption key ID is computed as: `[package_id][creator_address][nonce]`
4. Data is encrypted using Seal with threshold cryptography
5. Encrypted data is stored on-chain as a Sui object

### Decryption Flow

1. User requests decryption of an object
2. A session key is created and signed
3. Decryption keys are fetched from Seal servers
4. Transaction is built to approve decryption
5. Data is decrypted using the session key and decryption keys
6. Decrypted data is displayed to the user

### Access Control

- Only the owner of the `PrivateData` object can call `seal_approve`
- The encryption key ID must match: `[package_id][creator][nonce]`
- This ensures only authorized users can decrypt the data

## Technologies

- **Blockchain**: Sui
- **Smart Contracts**: Move
- **Frontend**: React 18, TypeScript
- **UI**: Radix UI Themes
- **Encryption**: Seal (Mysten Labs)
- **Build Tool**: Vite

## Dependencies

### Frontend
- `@mysten/dapp-kit`: Sui dApp integration
- `@mysten/seal`: Seal encryption library
- `@mysten/sui`: Sui SDK
- `@radix-ui/themes`: UI components
- `react`: React library

### Contracts
- Sui Framework: Latest testnet version

## Security Considerations

- Private data is encrypted before being stored on-chain
- Only the owner can decrypt their data
- Seal uses threshold cryptography for key management
- Session keys have a TTL (Time To Live) for additional security

## License

This project is licensed under the Apache 2.0 License - see the LICENSE file for details.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## Resources

- [Sui Documentation](https://docs.sui.io/)
- [Seal Documentation](https://github.com/MystenLabs/seal)
- [Move Language](https://move-book.com/)
- [Sui dApp Kit](https://sdk.mystenlabs.com/dapp-kit)

## Support

For issues and questions, please open an issue on the repository.

