import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { network } from 'hardhat';
import { zeroAddress } from 'viem';

void describe('VeilVest', async function () {
  const connection = await network.create();
  const { fhevm, viem } = connection;
  const [creator, beneficiary, auditor, stranger] = await viem.getWalletClients();
  const publicClient = await viem.getPublicClient();

  async function nowSeconds(): Promise<bigint> {
    const block = await publicClient.getBlock();
    return block.timestamp;
  }

  async function deployWithSchedule(unlockOffsets: [bigint, bigint, bigint] = [3600n, 7200n, 10800n]) {
    const token = await viem.deployContract('MockConfidentialToken');
    const veilVest = await viem.deployContract('VeilVest', [token.address]);
    const now = await nowSeconds();
    const unlockTimes = unlockOffsets.map((offset) => now + offset) as [bigint, bigint, bigint];

    const encrypted = await Promise.all(
      [100n, 200n, 300n].map((value) =>
        fhevm.helpers.encryptUint64({
          value,
          contractAddress: veilVest.address,
          userAddress: creator.account.address,
        }),
      ),
    );

    await veilVest.write.createSchedule(
      [
        beneficiary.account.address,
        unlockTimes,
        encrypted.map((e) => e.externalEuint64) as [`0x${string}`, `0x${string}`, `0x${string}`],
        encrypted.map((e) => e.inputProof) as [`0x${string}`, `0x${string}`, `0x${string}`],
      ],
      { account: creator.account },
    );

    return { veilVest, token, unlockTimes };
  }

  void it('lets the beneficiary decrypt each tranche amount', async function () {
    const { veilVest } = await deployWithSchedule();

    for (const [index, expected] of [100n, 200n, 300n].entries()) {
      const clear = await fhevm.helpers.decryptUint64({
        euint64: await veilVest.read.getTrancheAmount([0n, index]),
        contractAddress: veilVest.address,
        userAddress: beneficiary.account.address,
      });
      assert.equal(clear, expected);
    }
  });

  void it('rejects tranche decryption by a third party', async function () {
    const { veilVest } = await deployWithSchedule();

    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: await veilVest.read.getTrancheAmount([0n, 0]),
        contractAddress: veilVest.address,
        userAddress: stranger.account.address,
      }),
    );
  });

  void it('keeps the total hidden until the creator authorizes an auditor', async function () {
    const { veilVest } = await deployWithSchedule();
    const total = await veilVest.read.getTotal([0n]);

    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: total,
        contractAddress: veilVest.address,
        userAddress: auditor.account.address,
      }),
    );

    await veilVest.write.authorizeAuditor([0n, auditor.account.address], { account: creator.account });

    const clearTotal = await fhevm.helpers.decryptUint64({
      euint64: total,
      contractAddress: veilVest.address,
      userAddress: auditor.account.address,
    });
    assert.equal(clearTotal, 600n);

    // Selective disclosure: the auditor still cannot see individual tranches.
    await assert.rejects(
      fhevm.helpers.decryptUint64({
        euint64: await veilVest.read.getTrancheAmount([0n, 0]),
        contractAddress: veilVest.address,
        userAddress: auditor.account.address,
      }),
    );
  });

  void it('only the creator can authorize an auditor', async function () {
    const { veilVest } = await deployWithSchedule();

    await assert.rejects(
      veilVest.write.authorizeAuditor([0n, auditor.account.address], { account: stranger.account }),
    );
  });

  void it('rejects claiming before unlock and by non-beneficiaries', async function () {
    const { veilVest } = await deployWithSchedule();

    await assert.rejects(veilVest.write.claim([0n, 0], { account: beneficiary.account }));
    await assert.rejects(veilVest.write.claim([0n, 0], { account: stranger.account }));
  });

  void it('lets the beneficiary claim an unlocked tranche exactly once', async function () {
    // First tranche already unlocked (demo schedule), the rest in the future.
    const { veilVest, token } = await deployWithSchedule([-60n, 3600n, 7200n]);

    // Creator funds the pool with the full schedule total (600).
    const pool = await fhevm.helpers.encryptUint64({
      value: 600n,
      contractAddress: token.address,
      userAddress: creator.account.address,
    });
    await token.write.mint([veilVest.address, pool.externalEuint64, pool.inputProof], {
      account: creator.account,
    });

    await veilVest.write.claim([0n, 0], { account: beneficiary.account });

    // Settlement is real: beneficiary balance and claimed amount both decrypt to 100.
    const balance = await fhevm.helpers.decryptUint64({
      euint64: await token.read.confidentialBalanceOf([beneficiary.account.address]),
      contractAddress: token.address,
      userAddress: beneficiary.account.address,
    });
    assert.equal(balance, 100n);
    const claimedAmount = await fhevm.helpers.decryptUint64({
      euint64: await veilVest.read.getClaimedAmount([0n, 0]),
      contractAddress: veilVest.address,
      userAddress: beneficiary.account.address,
    });
    assert.equal(claimedAmount, 100n);

    const [, , , claimed] = await veilVest.read.getScheduleMeta([0n]);
    assert.deepEqual(claimed, [true, false, false]);

    await assert.rejects(veilVest.write.claim([0n, 0], { account: beneficiary.account }));
  });

  void it('validates beneficiary and unlock times', async function () {
    const token = await viem.deployContract('MockConfidentialToken');
    const veilVest = await viem.deployContract('VeilVest', [token.address]);
    const now = await nowSeconds();
    const encrypted = await Promise.all(
      [1n, 2n, 3n].map((value) =>
        fhevm.helpers.encryptUint64({
          value,
          contractAddress: veilVest.address,
          userAddress: creator.account.address,
        }),
      ),
    );
    const amounts = encrypted.map((e) => e.externalEuint64) as [`0x${string}`, `0x${string}`, `0x${string}`];
    const proofs = encrypted.map((e) => e.inputProof) as [`0x${string}`, `0x${string}`, `0x${string}`];

    await assert.rejects(
      veilVest.write.createSchedule([zeroAddress, [now + 1n, now + 2n, now + 3n], amounts, proofs], {
        account: creator.account,
      }),
    );
    await assert.rejects(
      veilVest.write.createSchedule(
        [beneficiary.account.address, [now + 3n, now + 2n, now + 1n], amounts, proofs],
        { account: creator.account },
      ),
    );
  });
});
