import { useCurrentAccount, useSignAndExecuteTransaction, useSuiClientQuery, useSuiClient } from "@mysten/dapp-kit";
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
} from "@radix-ui/themes";
import { SealClient } from "@mysten/seal";
import { useState, useMemo, useEffect } from "react";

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

                </Box>
            </Card>

        </Flex>
    );
}