import { useCurrentAccount, useSignAndExecuteTransaction, useSignPersonalMessage, useSuiClientQuery, useSuiClient } from "@mysten/dapp-kit";
import { Transaction } from "@mysten/sui/transactions";
import { fromHex, toHex } from "@mysten/sui/utils";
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
import { useState, useMemo, useEffect, useRef } from "react";
import { ExternalLinkIcon } from "@radix-ui/react-icons";
import "./PrivateData.css";

const PACKAGE_ID = import.meta.env.VITE_PACKAGE_ID || "";
const MODULE_NAME = "private_data";
const ENCRYPTION_THRESHOLD = 1;

interface PrivateDataObject {
  objectId: string;
  creator: string;
  nonce: Uint8Array;
  data: Uint8Array;
  previousTransaction?: string;
  timestamp?: number;
}

export function PrivateData() {
  const currentAccount = useCurrentAccount();
  const suiClient = useSuiClient();

  const getExplorerUrl = (objectId: string) => {
    const network = import.meta.env.VITE_NETWORK || "testnet";
    return `https://suiexplorer.com/object/${objectId}?network=${network}`;
  };
  const [data, setData] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const { mutate: signAndExecute } = useSignAndExecuteTransaction();
  const { mutate: signPersonalMessage } = useSignPersonalMessage();
  const [isDecrypting, setIsDecrypting] = useState<string | null>(null);
  const [decryptedData, setDecryptedData] = useState<Record<string, string>>({});
  const [newObjectIds, setNewObjectIds] = useState<Set<string>>(new Set());
  const previousObjectIdsRef = useRef<Set<string>>(new Set());
  const [sessionKey, setSessionKey] = useState<SessionKey | null>(null);
  const [sessionKeyCreatedAt, setSessionKeyCreatedAt] = useState<number | null>(null);
  const [remainingTime, setRemainingTime] = useState<number | null>(null);
  const SESSION_KEY_TTL_MINUTES = 1;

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

  const { data: ownedObjects, refetch: refetchOwnedObjects } = useSuiClientQuery(
    "getOwnedObjects",
    {
      owner: currentAccount?.address as string,
      filter: {
        StructType: `${PACKAGE_ID}::${MODULE_NAME}::PrivateData`,
      },
      options: {
        showContent: true,
        showType: true,
        showPreviousTransaction: true,
      },
    },
    {
      enabled: !!currentAccount && PACKAGE_ID !== "",
    }
  );

  const clientObjects: PrivateDataObject[] = useMemo(() => {
    if (!ownedObjects?.data) return [];

    return ownedObjects.data
      .map((obj) => {
        if (!obj.data?.content || !("fields" in obj.data.content)) {
          return null;
        }
        const fields = obj.data.content.fields as any;
        return {
          objectId: obj.data?.objectId || "",
          creator: fields.creator || "",
          nonce: new Uint8Array(fields.nonce),
          data: new Uint8Array(fields.data),
          previousTransaction: obj.data?.previousTransaction,
        } as PrivateDataObject;
      })
      .filter((obj): obj is PrivateDataObject => obj !== null);
  }, [ownedObjects]);

  const [objectsWithTimestamps, setObjectsWithTimestamps] = useState<PrivateDataObject[]>(clientObjects);

  useEffect(() => {
    const fetchTimestamps = async () => {
      if (!clientObjects.length || !suiClient) {
        setObjectsWithTimestamps(clientObjects);
        return;
      }

      const objectsWithTimestamps = await Promise.all(
        clientObjects.map(async (obj) => {
          if (!obj.previousTransaction) return { ...obj, timestamp: 0 };

          try {
            const tx = await suiClient.getTransactionBlock({
              digest: obj.previousTransaction,
              options: { showEffects: false },
            });
            const timestamp = tx.timestampMs ? Number(tx.timestampMs) : 0;
            return { ...obj, timestamp };
          } catch (error) {
            console.error(`Error fetching transaction ${obj.previousTransaction}:`, error);
            return { ...obj, timestamp: 0 };
          }
        })
      );

      const sorted = objectsWithTimestamps.sort((a, b) => {
        if (a.timestamp && b.timestamp) {
          return b.timestamp - a.timestamp;
        }
        if (a.timestamp) return -1;
        if (b.timestamp) return 1;
        if (a.previousTransaction && b.previousTransaction) {
          return b.previousTransaction.localeCompare(a.previousTransaction);
        }
        return 0;
      });

      setObjectsWithTimestamps(sorted);
    };

    fetchTimestamps();
  }, [clientObjects, suiClient]);

  useEffect(() => {
    const currentIds = new Set(objectsWithTimestamps.map(obj => obj.objectId));
    const newIds = objectsWithTimestamps
      .filter(obj => !previousObjectIdsRef.current.has(obj.objectId))
      .map(obj => obj.objectId);

    if (newIds.length > 0 && previousObjectIdsRef.current.size > 0) {
      setNewObjectIds(new Set(newIds));
      setTimeout(() => setNewObjectIds(new Set()), 600);
    }

    previousObjectIdsRef.current = currentIds;
  }, [objectsWithTimestamps]);

  useEffect(() => {
    if (!sessionKey || !sessionKeyCreatedAt) {
      setRemainingTime(null);
      return;
    }

    const updateRemainingTime = () => {
      if (sessionKey.isExpired()) {
        setSessionKey(null);
        setSessionKeyCreatedAt(null);
        setRemainingTime(0);
        return;
      }

      const now = Date.now();
      const elapsed = (now - sessionKeyCreatedAt) / 1000 / 60;
      const remaining = Math.max(0, SESSION_KEY_TTL_MINUTES - elapsed);
      setRemainingTime(remaining);
    };

    updateRemainingTime();
    const interval = setInterval(updateRemainingTime, 1000);

    return () => clearInterval(interval);
  }, [sessionKey, sessionKeyCreatedAt]);

  const createSessionKey = async (): Promise<SessionKey> => {
    const newSessionKey = await SessionKey.create({
      address: currentAccount?.address as string,
      packageId: PACKAGE_ID,
      ttlMin: SESSION_KEY_TTL_MINUTES,
      suiClient
    });

    const message = await newSessionKey.getPersonalMessage();

    await new Promise<void>((resolve, reject) => {
      signPersonalMessage(
        { message },
        {
          onSuccess: async ({ signature }) => {
            try {
              await newSessionKey.setPersonalMessageSignature(signature);
              setSessionKey(newSessionKey);
              setSessionKeyCreatedAt(Date.now());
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

    return newSessionKey;
  };

  const handleDecrypt = async (obj: PrivateDataObject) => {
    setIsDecrypting(obj.objectId);

    let currentSessionKey = sessionKey;

    if (!currentSessionKey || currentSessionKey.isExpired()) {
      try {
        currentSessionKey = await createSessionKey();
      } catch (error) {
        console.error("Failed to create session key:", error);
        setIsDecrypting(null);
        return;
      }
    }

    const creatorBytes = fromHex(obj.creator);
    const idArray = new Uint8Array([...creatorBytes, ...obj.nonce]);
    const idHex = toHex(idArray);

    try {
      const tx = new Transaction();
      tx.moveCall({
        target: `${PACKAGE_ID}::${MODULE_NAME}::seal_approve`,
        arguments: [
          tx.pure.vector("u8", idArray),
          tx.object(obj.objectId),
        ],
      });

      const txBytesResult = await tx.build({ client: suiClient, onlyTransactionKind: true });

      await sealClient?.fetchKeys({
        ids: [idHex],
        txBytes: txBytesResult,
        sessionKey: currentSessionKey,
        threshold: ENCRYPTION_THRESHOLD,
      });

      const decryptedBytes = await sealClient?.decrypt({
        data: obj.data,
        sessionKey: currentSessionKey,
        txBytes: txBytesResult,
      }) as Uint8Array;

      if (!decryptedBytes) {
        throw new Error("Failed to decrypt: No data returned");
      }

      const decryptedData = new TextDecoder().decode(decryptedBytes);
      setDecryptedData((prev) => ({ ...prev, [obj.objectId]: decryptedData }));
    } catch (error) {
      console.error("Decryption failed:", error);
      setDecryptedData((prev) => ({
        ...prev,
        [obj.objectId]: "Failed to decrypt data"
      }));
    } finally {
      setIsDecrypting(null);
    }
  };

  const handleCreate = async () => {
    if (!currentAccount || !data || !sealClient) {
      alert("Please fill in data field and ensure SealClient is initialized");
      return;
    }

    setIsCreating(true);
    const nonce = crypto.getRandomValues(new Uint8Array(5));
    const addressBytes = fromHex(currentAccount.address);
    const dataBytes = new TextEncoder().encode(data);
    const id = toHex(new Uint8Array([...addressBytes, ...nonce]));

    const { encryptedObject: encryptedBytes } = await sealClient.encrypt({
      threshold: ENCRYPTION_THRESHOLD,
      packageId: PACKAGE_ID,
      id,
      data: dataBytes,
    });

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

          setIsCreating(false);
          setData("");
          await refetchOwnedObjects();
        },
        onError: (error) => {
          console.error("Error creating private data:", error);
          setIsCreating(false);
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

  if (PACKAGE_ID === "") {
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
    <Flex direction="column" gap="4" className="private-data-container">
      <Heading size="6">Private Data Management with Seal</Heading>
      <Text size="2" color="gray">
        Store encrypted data using Seal. Only you can decrypt your data. Ownership transfer moves
        custody without exposing the data.
      </Text>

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

      {sessionKey && remainingTime !== null && (
        <Card>
          <Box p="3">
            <Flex justify="between" align="center" gap="2">
              <Text size="2" weight="medium">Session Key:</Text>
              <Text size="2" color={remainingTime < .25 ? "red" : remainingTime < .75 ? "orange" : "green"}>
                {remainingTime > 0
                  ? `${Math.floor(remainingTime)}:${String(Math.floor((remainingTime % 1) * 60)).padStart(2, "0")} remaining`
                  : "Expired - Please decrypt again"}
              </Text>
            </Flex>
          </Box>
        </Card>
      )}

      <Card>
        <Box p="4">
          <Heading size="4" mb="3">
            Your Private Data Objects
          </Heading>
          <Flex direction="column" gap="3">
            {objectsWithTimestamps.map((obj) => (
              <Card
                key={obj.objectId}
                variant="surface"
                className={newObjectIds.has(obj.objectId) ? "new-item" : ""}
              >
                <Box p="3">
                  <Flex direction="column" gap="2">
                    {obj.timestamp ? (
                      <Flex justify="between" align="center" wrap="wrap" gap="2">
                        <Text size="2" weight="medium">Created:</Text>
                        <Text size="1" color="gray">
                          {new Date(obj.timestamp).toLocaleString()}
                        </Text>
                      </Flex>
                    ) : null}
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Object ID:</Text>
                      <Flex align="center" gap="2">
                        <Badge variant="soft" className="object-id-badge">
                          {obj.objectId}
                          <button
                            onClick={() => {
                              window.open(getExplorerUrl(obj.objectId), "_blank");
                            }}
                            className="explorer-button"
                            title="Open in Sui Explorer"
                          >
                            <ExternalLinkIcon width="16" height="16" />
                          </button>
                        </Badge>

                      </Flex>
                    </Flex>
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Creator: </Text>
                      <Text size="1" color="gray" className="break-word">
                        {obj.creator}
                      </Text>
                    </Flex>
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Nonce: </Text>
                      <Text size="1" color="gray" className="break-word">
                        [{Array.from(obj.nonce).toString()}]
                      </Text>
                    </Flex>
                    <Flex justify="between" align="center" wrap="wrap" gap="2">
                      <Text size="2" weight="medium">Data: </Text>
                      <Text size="1" color="gray" className="break-word">
                        {obj.data.length} bytes
                      </Text>
                    </Flex>
                    <Separator size="2" />
                    <Flex direction="column" gap="2">
                      <Button
                        variant="outline"
                        size="2"
                        onClick={() => handleDecrypt(obj)}
                        disabled={isDecrypting === obj.objectId}
                      >
                        {isDecrypting === obj.objectId ? "Decrypting..." : "Decrypt Data"}
                      </Button>
                      {decryptedData[obj.objectId] ? (
                        <Text size="2" color="green">Decrypted Data: {decryptedData[obj.objectId]}</Text>
                      ) : (
                        <Text size="2" color="gray">No decrypted data</Text>
                      )}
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