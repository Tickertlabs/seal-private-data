import { useCurrentAccount, useSignAndExecuteTransaction, useSignPersonalMessage, useSuiClientQuery, useSuiClient } from "@mysten/dapp-kit";
import { Transaction } from "@mysten/sui/transactions";
import { fromHEX, fromHex, toHex } from "@mysten/sui/utils";
import {
  Box,
  Button,
  Card,
  Flex,
  Heading,
  Text,
  TextArea,
  Badge,
  Separator,
} from "@radix-ui/themes";
import { SealClient, SessionKey } from "@mysten/seal";
import { useState, useMemo, useEffect } from "react";
import { SuiClient } from "@mysten/sui/client";

// Contract package ID - should be set after deployment
const PACKAGE_ID = import.meta.env.VITE_PACKAGE_ID || "0xa639022ad93d46dd53b12856168799d0443d39706bb7aaf7f5165b9ea38f6808";
const MODULE_NAME = "private_data";
const ENCRYPTION_THRESHOLD = 1;

export function PrivateData() {
  const currentAccount = useCurrentAccount();
  const suiClient = useSuiClient();
  const [data, setData] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const { mutate: signAndExecute } = useSignAndExecuteTransaction();
  const { mutate: signPersonalMessage } = useSignPersonalMessage();
  const [isDecrypting, setIsDecrypting] = useState<string | null>(null);
  const [sessionKey, setSessionKey] = useState<string | null>(null);
  const [decryptedData, setDecryptedData] = useState<Record<string, string>>({});

  const serverObjectIds = ["0x73d05d62c18d9374e3ea529e8e0ed6161da1a141a94d3f76ae3fe4e99356db75", "0xf5d14a81a982144ae441cd7d64b09027f116a468bd36e7eca494f750591623c8"];

  const sealClient = useMemo(() => {
    if (!suiClient) return null;

    return new SealClient({
      suiClient,
      serverConfigs: serverObjectIds.map((id) => ({
        objectId: id,
        weight: 1
      })),
      verifyKeyServers: false,
    });
  }, [suiClient]);

  // Fetch owned objects filtered by PrivateData type
  const { data: ownedObjects } = useSuiClientQuery(
    "getOwnedObjects",
    {
      owner: currentAccount?.address as string,
      filter: {
        StructType: `${PACKAGE_ID}::${MODULE_NAME}::PrivateData`,
      },
      options: {
        showContent: true,
        showType: true,
      },
    },
    {
      enabled: !!currentAccount && PACKAGE_ID !== "0x0",
    }
  );

  useEffect(() => {
    console.log("ownedObjects changed:", ownedObjects);
  }, [ownedObjects]);

  const handleDecrypt = async (object: any) => {
    setIsDecrypting(object.data?.objectId);

    const sessionKey = await SessionKey.create({
      address: currentAccount?.address as string,
      packageId: PACKAGE_ID,
      ttlMin: 10, // TTL of 10 minutes
      suiClient
    });

    const message = await sessionKey.getPersonalMessage();
    console.log("message", message);
    console.log("caner 1");

    // Wrap signPersonalMessage in a Promise so we can await onSuccess before proceeding
    await new Promise<void>((resolve, reject) => {
      signPersonalMessage(
        {
          message
        },
        {
          onSuccess: async ({ signature }) => {
            try {
              console.log("signature", signature);
              await sessionKey.setPersonalMessageSignature(signature); // Initialization complete
              resolve();
            } catch (e) {
              reject(e);
            }
          },
          onError: (error) => {
            console.error("Error creating session key:", error);
            reject(error);
          },
        }
      );
    });


    // Fix: Properly combine creator and nonce as Uint8Array, then convert to hex.
    const creatorBytes = fromHex(object.data?.content?.fields.creator);
    const nonceBytes = object.data?.content?.fields.nonce instanceof Uint8Array
      ? object.data?.content?.fields.nonce
      : new Uint8Array(object.data?.content?.fields.nonce);

    // Combine into a single Uint8Array
    const idArray = new Uint8Array(creatorBytes.length + nonceBytes.length);
    idArray.set(creatorBytes, 0);
    idArray.set(nonceBytes, creatorBytes.length);

    const idHex = toHex(idArray);

    try {
      // Remove noisy logs and clarify intent.
      // Build the transaction to approve decryption
      const tx = new Transaction();
      tx.moveCall({
        target: `${PACKAGE_ID}::${MODULE_NAME}::seal_approve`,
        arguments: [
          tx.pure.vector("u8", idArray),
          tx.object(object.data?.objectId),
        ],
      });

      const txBytesResult = await tx.build({ client: suiClient, onlyTransactionKind: true });

      // Ensure txBytes is Uint8Array (tx.build returns Uint8Array)
      const txBytes = txBytesResult instanceof Uint8Array 
        ? txBytesResult 
        : new Uint8Array(txBytesResult);

      // Convert data field to Uint8Array if needed
      let dataBytes: Uint8Array;
      const rawData = object.data?.content?.fields.data;
      if (rawData instanceof Uint8Array) {
        dataBytes = rawData;
      } else if (typeof rawData === 'string') {
        // If it's a hex string, convert it
        dataBytes = fromHex(rawData);
      } else if (Array.isArray(rawData)) {
        // If it's an array, convert to Uint8Array
        dataBytes = new Uint8Array(rawData);
      } else {
        throw new Error(`Unexpected data format: ${typeof rawData}`);
      }

      // Fetch decryption keys
      await sealClient?.fetchKeys({
        ids: [idHex],
        txBytes: txBytes,
        sessionKey,
        threshold: ENCRYPTION_THRESHOLD,
      });

      // Decrypt the data
      const decryptedBytes = await sealClient?.decrypt({
        data: dataBytes,
        sessionKey,
        txBytes: txBytes,
      }) as Uint8Array;

      if (!decryptedBytes) {
        throw new Error("Failed to decrypt: No data returned");
      }

      const decryptedData = new TextDecoder().decode(decryptedBytes);
      setDecryptedData((prev) => ({ ...prev, [object.data?.objectId]: decryptedData }));
    } catch (error) {
      console.error("Decryption failed:", error);
      setDecryptedData((prev) => ({
        ...prev,
        [object.data?.objectId]: "Failed to decrypt data"
      }));
    } finally {
      setIsDecrypting(null);
    }
  };

  const handleCreate = async () => {
    if (!currentAccount || !data || !sealClient) {
      alert("Please fill in both nonce and data fields and ensure SealClient is initialized");
      return;
    }

    setIsCreating(true);
    const nonce = crypto.getRandomValues(new Uint8Array(5))
    const addressBytes = fromHex(currentAccount.address);
    const dataBytes = new TextEncoder().encode(data);

    const id = toHex(new Uint8Array([...addressBytes, ...nonce]));

    const { encryptedObject: encryptedBytes } = await sealClient.encrypt({
      threshold: ENCRYPTION_THRESHOLD,
      packageId: PACKAGE_ID,
      id,
      data: dataBytes,
    });

    console.log("dataBytes", dataBytes);
    console.log("encryptedBytes", encryptedBytes);

    const tx = new Transaction();
    tx.moveCall({
      target: `${PACKAGE_ID}::${MODULE_NAME}::store_entry`,
      arguments: [
        tx.pure.vector("u8", nonce),
        tx.pure.vector("u8", encryptedBytes),
      ],
    });

    signAndExecute(
      { transaction: tx },
      {
        onSuccess: async ({ digest }) => {
          await suiClient.waitForTransaction({
            digest,
            options: {
              showEffects: true,
              showObjectChanges: true,
            },
          });

          console.log("digest", digest);
          setIsCreating(false);
          setData("");
          alert("Private data created successfully");
        },
        onError: (error) => {
          console.error("Error creating private data:", error);
        },
      }
    );
  };

  if (!currentAccount) {
    return (
      <Card>
        <Box p="4">
          <Text>Please connect your wallet to use Private Data</Text>
        </Box>
      </Card>
    );
  }

  if (PACKAGE_ID === "0x0") {
    return (
      <Card>
        <Box p="4">
          <Text color="red">
            Package ID not configured. Please set VITE_PACKAGE_ID environment variable.
          </Text>
        </Box>
      </Card>
    );
  }

  if (!sealClient) {
    return (
      <Card>
        <Box p="4">
          <Text color="red">
            Failed to initialize SealClient. Please check your configuration.
          </Text>
        </Box>
      </Card>
    );
  }

  return (
    <Flex direction="column" gap="4" style={{ width: "100%", maxWidth: "100%" }}>
      <Heading size="6">Private Data Management with Seal</Heading>
      <Text size="2" color="gray">
        Store encrypted data using Seal. Only you can decrypt your data. Ownership transfer moves
        custody without exposing the data.
      </Text>

      {/* Create New Private Data */}
      <Card>
        <Box p="4">
          <Heading size="4" mb="3">
            Create New Private Data
          </Heading>
          <Flex direction="column" gap="3">
            <Box>
              <Text size="2" weight="medium" mb="1" as="div">
                Data (will be encrypted with Seal)
              </Text>
              <TextArea
                placeholder="Enter your private data"
                value={data}
                onChange={(e) => setData(e.target.value)}
                disabled={isCreating}
                rows={4}
              />
            </Box>
            <Button
              onClick={handleCreate}
              disabled={isCreating || !data || !sealClient}
              size="3"
            >
              {isCreating ? "Encrypting and Creating..." : "Create Private Data"}
            </Button>
          </Flex>
        </Box>
      </Card>

      {/* List Private Data Objects */}
      <Card>
        <Box p="4">
          <Heading size="4" mb="3">
            Your Private Data Objects
          </Heading>
          <Flex direction="column" gap="3">
            {ownedObjects?.data.map((object) => (
              <Card key={object.data?.objectId} variant="surface">
                <Box p="3">
                  <Flex direction="column" gap="2">
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Object ID:
                      </Text>
                      <Badge variant="soft" style={{ wordBreak: "break-all", maxWidth: "100%" }}>
                        {object.data?.objectId}
                      </Badge>
                    </Flex>
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Creator: </Text>
                      <Text size="1" color="gray" style={{ wordBreak: "break-all", maxWidth: "100%" }}>
                        {object.data?.content?.fields.creator}
                      </Text>
                    </Flex>
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Nonce: </Text>
                      <Text size="1" color="gray" style={{ wordBreak: "break-all", maxWidth: "100%" }}>
                        {new TextDecoder().decode(new Uint8Array(object.data?.content?.fields.nonce))}
                      </Text>
                    </Flex>
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Data: </Text>
                      <Text size="1" color="gray" style={{ wordBreak: "break-all", maxWidth: "100%" }}>
                        {object.data?.content?.fields.data.length} bytes
                      </Text>
                    </Flex>
                    <Separator size="2" />
                    <Flex direction="column" gap="2">
                      <Button
                        variant="outline"
                        size="2"
                        onClick={() => handleDecrypt(object)}
                        disabled={isDecrypting === object.data?.objectId}
                      >
                        {isDecrypting === object.data?.objectId ? "Decrypting..." : "Decrypt Data"}
                      </Button>
                      <Text size="1" color="gray" style={{ wordBreak: "break-all", maxWidth: "100%" }}>
                        {decryptedData[object.data?.objectId] ? "Decrypted Data: " + decryptedData[object.data?.objectId] : "No decrypted data"}
                      </Text>
                    </Flex>
                  </Flex>
                </Box>
              </Card>
            ))}
          </Flex>
        </Box>
      </Card>

    </Flex>
  );
}