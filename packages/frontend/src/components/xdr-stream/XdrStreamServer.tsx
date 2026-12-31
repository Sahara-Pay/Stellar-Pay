import { Suspense } from "react";
import { Address, Asset, StrKey, xdr } from "@stellar/stellar-sdk";
import {
  XdrOperationCard,
  type DecodedContractArg,
  type DecodedOperation,
  type OperationType,
} from "./XdrOperationCard";
import {
  XdrEnvelopeErrorBoundary,
  XdrStreamErrorBoundary,
} from "./XdrStreamErrorBoundary";
import { HeaderSkeleton, OperationSkeleton } from "./XdrStreamSkeletons";

function decodeOperationType(opType: xdr.OperationType): OperationType {
  const map: Partial<Record<string, OperationType>> = {
    createAccount: "create_account",
    payment: "payment",
    pathPaymentStrictReceive: "path_payment_strict_receive",
    pathPaymentStrictSend: "path_payment_strict_send",
    manageSellOffer: "manage_sell_offer",
    manageBuyOffer: "manage_buy_offer",
    createPassiveSellOffer: "create_passive_sell_offer",
    setOptions: "set_options",
    changeTrust: "change_trust",
    allowTrust: "allow_trust",
    accountMerge: "account_merge",
    manageData: "manage_data",
    bumpSequence: "bump_sequence",
    createClaimableBalance: "create_claimable_balance",
    claimClaimableBalance: "claim_claimable_balance",
    beginSponsoringFutureReserves: "begin_sponsoring_future_reserves",
    endSponsoringFutureReserves: "end_sponsoring_future_reserves",
    revokeSponsorship: "revoke_sponsorship",
    clawback: "clawback",
    clawbackClaimableBalance: "clawback_claimable_balance",
    setTrustLineFlags: "set_trust_line_flags",
    liquidityPoolDeposit: "liquidity_pool_deposit",
    liquidityPoolWithdraw: "liquidity_pool_withdraw",
    invokeHostFunction: "invoke_host_function",
    extendFootprintTtl: "extend_footprint_ttl",
    restoreFootprint: "restore_footprint",
  };
  const name = opType.name ?? String(opType);
  return map[name] ?? "unknown";
}

function formatScAddress(scAddress: xdr.ScAddress): string {
  try {
    return Address.fromScAddress(scAddress).toString();
  } catch {
    if (scAddress.switch() === xdr.ScAddressType.scAddressTypeAccount()) {
      const accountId = scAddress.accountId();
      return accountId.ed25519()?.toString("hex") ?? "unknown";
    }
    const contractId = scAddress.contractId();
    return contractId ? `contract:${Buffer.from(contractId).toString("hex")}` : "unknown";
  }
}

function formatMuxedAccount(muxed: xdr.MuxedAccount): string {
  try {
    if (muxed.switch() === xdr.CryptoKeyType.keyTypeEd25519()) {
      return StrKey.encodeEd25519PublicKey(muxed.ed25519());
    }
    if (muxed.switch() === xdr.CryptoKeyType.keyTypeMuxedEd25519()) {
      return StrKey.encodeEd25519PublicKey(muxed.med25519().ed25519());
    }
  } catch {
    // Fallback to base64 XDR if key encoding fails
  }
  return muxed.toXDR("base64");
}

function formatAsset(xdrAsset: xdr.Asset): string {
  try {
    const asset = Asset.fromOperation(xdrAsset);
    return asset.isNative()
      ? "XLM"
      : `${asset.getCode()}:${asset.getIssuer().slice(0, 8)}...`;
  } catch {
    return "unknown";
  }
}

function formatAssetCode(xdrAsset: xdr.Asset): string {
  try {
    const asset = Asset.fromOperation(xdrAsset);
    return asset.isNative() ? "XLM" : asset.getCode();
  } catch {
    return "unknown";
  }
}

function formatChangeTrustAsset(line: xdr.ChangeTrustAsset): string {
  switch (line.switch()) {
    case xdr.AssetType.assetTypeNative():
      return "XLM";
    case xdr.AssetType.assetTypeCreditAlphanum4():
      return line.alphaNum4().assetCode().toString("utf-8").replace(/\0/g, "");
    case xdr.AssetType.assetTypeCreditAlphanum12():
      return line.alphaNum12().assetCode().toString("utf-8").replace(/\0/g, "");
    case xdr.AssetType.assetTypePoolShare():
      return "LiquidityPoolShare";
    default:
      return "unknown";
  }
}

function decodeScVal(val: xdr.ScVal): string {
  const fallback = val.toXDR("base64");
  try {
    switch (val.switch()) {
      case xdr.ScValType.scvBool():
        return String(val.b());
      case xdr.ScValType.scvVoid():
        return "void";
      case xdr.ScValType.scvU32():
        return String(val.u32());
      case xdr.ScValType.scvI32():
        return String(val.i32());
      case xdr.ScValType.scvU64():
        return val.u64().toString();
      case xdr.ScValType.scvI64():
        return val.i64().toString();
      case xdr.ScValType.scvU128(): {
        const parts = val.u128();
        const hi = BigInt(parts.hi().toString());
        const lo = BigInt(parts.lo().toString());
        return ((hi << BigInt(64)) + lo).toString();
      }
      case xdr.ScValType.scvI128(): {
        const parts = val.i128();
        const hi = BigInt(parts.hi().toString());
        const lo = BigInt(parts.lo().toString());
        return ((hi << BigInt(64)) + lo).toString();
      }
      case xdr.ScValType.scvBytes():
        return Buffer.from(val.bytes()).toString("hex");
      case xdr.ScValType.scvString():
        return val.str().toString("utf-8");
      case xdr.ScValType.scvSymbol():
        return val.sym().toString("utf-8");
      case xdr.ScValType.scvAddress():
        return formatScAddress(val.address());
      case xdr.ScValType.scvTimepoint():
        return val.timepoint().toString();
      case xdr.ScValType.scvDuration():
        return val.duration().toString();
      default:
        return fallback.slice(0, 64) + (fallback.length > 64 ? "..." : "");
    }
  } catch {
    return fallback;
  }
}

function decodeInvokeHostFunctionOp(op: xdr.InvokeHostFunctionOp): {
  hostFunctionSummary: string;
  contractArgs?: DecodedContractArg[];
  auth: string[];
} {
  const fn = op.hostFunction();
  let hostFunctionSummary: string = fn.switch().name ?? "unknown";
  let contractArgs: DecodedContractArg[] | undefined;

  if (fn.switch() === xdr.HostFunctionType.hostFunctionTypeInvokeContract()) {
    const invoke = fn.invokeContract();
    const contractAddr = formatScAddress(invoke.contractAddress());
    const fnName = invoke.functionName().toString("utf-8");
    hostFunctionSummary = `invoke(${contractAddr}.${fnName})`;
    contractArgs = invoke.args().map((arg) => ({
      type: arg.switch().name ?? `ScVal(${arg.switch().value})`,
      value: decodeScVal(arg),
    }));
  }

  const auth = op.auth().map((entry) => {
    const credType = entry.credentials().switch().name ?? "unknown";
    return `auth(cred:${credType})`;
  });

  return {
    hostFunctionSummary,
    ...(contractArgs ? { contractArgs } : {}),
    auth,
  };
}

function decodeOperation(op: xdr.Operation, index: number): DecodedOperation {
  const body = op.body();
  const opType = decodeOperationType(body.switch());
  const details: Record<string, string> = {};
  let contractArgs: DecodedContractArg[] | undefined;

  switch (body.switch()) {
    case xdr.OperationType.createAccount(): {
      const args = body.createAccountOp();
      details["destination"] = StrKey.encodeEd25519PublicKey(args.destination().ed25519());
      details["starting_balance"] = args.startingBalance().toString();
      break;
    }
    case xdr.OperationType.payment(): {
      const args = body.paymentOp();
      details["destination"] = formatMuxedAccount(args.destination());
      details["asset"] = formatAsset(args.asset());
      details["amount"] = args.amount().toString();
      break;
    }
    case xdr.OperationType.manageSellOffer(): {
      const args = body.manageSellOfferOp();
      details["selling"] = formatAssetCode(args.selling());
      details["buying"] = formatAssetCode(args.buying());
      details["amount"] = args.amount().toString();
      details["price"] = `${args.price().n()}/${args.price().d()}`;
      details["offer_id"] = args.offerId().toString();
      break;
    }
    case xdr.OperationType.manageBuyOffer(): {
      const args = body.manageBuyOfferOp();
      details["selling"] = formatAssetCode(args.selling());
      details["buying"] = formatAssetCode(args.buying());
      details["amount"] = args.buyAmount().toString();
      details["price"] = `${args.price().n()}/${args.price().d()}`;
      details["offer_id"] = args.offerId().toString();
      break;
    }
    case xdr.OperationType.setOptions(): {
      const args = body.setOptionsOp();
      const homeDomain = args.homeDomain();
      if (homeDomain && homeDomain.length > 0) {
        details["home_domain"] = Buffer.from(homeDomain).toString("utf-8");
      }
      const signer = args.signer();
      if (signer) {
        details["signer_type"] = signer.key().switch().name ?? "unknown";
      }
      const inflationDest = args.inflationDest();
      if (inflationDest) {
        details["inflation_dest"] = StrKey.encodeEd25519PublicKey(inflationDest.ed25519());
      }
      if (args.setFlags()) details["set_flags"] = String(args.setFlags());
      if (args.clearFlags()) details["clear_flags"] = String(args.clearFlags());
      break;
    }
    case xdr.OperationType.changeTrust(): {
      const args = body.changeTrustOp();
      details["asset"] = formatChangeTrustAsset(args.line());
      details["limit"] = args.limit().toString();
      break;
    }
    case xdr.OperationType.accountMerge(): {
      details["destination"] = formatMuxedAccount(body.destination());
      break;
    }
    case xdr.OperationType.manageData(): {
      const args = body.manageDataOp();
      details["name"] = Buffer.from(args.dataName()).toString("utf-8");
      const dataValue = args.dataValue();
      if (dataValue) {
        details["value"] = Buffer.from(dataValue).toString("hex");
      } else {
        details["action"] = "remove";
      }
      break;
    }
    case xdr.OperationType.bumpSequence(): {
      details["bump_to"] = body.bumpSequenceOp().bumpTo().toString();
      break;
    }
    case xdr.OperationType.invokeHostFunction(): {
      const args = body.invokeHostFunctionOp();
      const decoded = decodeInvokeHostFunctionOp(args);
      details["functions"] = decoded.hostFunctionSummary;
      if (decoded.auth.length > 0) details["auth"] = decoded.auth.join(", ");
      contractArgs = decoded.contractArgs;
      break;
    }
    case xdr.OperationType.extendFootprintTtl(): {
      details["extend_to"] = String(body.extendFootprintTtlOp().extendTo());
      break;
    }
    case xdr.OperationType.restoreFootprint(): {
      details["note"] = "Restores expired ledger entries";
      break;
    }
    default:
      details["raw_type"] = body.switch().name ?? "unknown";
      break;
  }

  return {
    type: opType,
    index,
    details,
    ...(contractArgs ? { contractArgs } : {}),
  };
}

function TransactionHeader({
  envelope,
  operationCount,
  source,
  fee,
  isSoroban,
}: {
  envelope: xdr.TransactionEnvelope;
  operationCount: number;
  source: string;
  fee: string;
  isSoroban: boolean;
}) {
  const feeXlm = (Number(BigInt(fee)) / 10_000_000).toFixed(7);

  return (
    <div className="animate-fade-in rounded-2xl border border-white/10 bg-white/5 p-5">
      <div className="flex items-center gap-3 mb-4">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-stellar-purple/20 text-sm">
          📋
        </span>
        <span className="text-sm font-semibold text-white">
          Transaction Envelope
        </span>
        <span className="ml-auto rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-xs text-white/50">
          {envelope.switch().name?.replace(/_/g, " ") ?? "unknown type"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <span className="block text-[11px] font-medium uppercase tracking-wider text-white/40">
            Source
          </span>
          <span className="font-mono text-xs text-white/80">
            {source.length > 16
              ? `${source.slice(0, 8)}...${source.slice(-6)}`
              : source}
          </span>
        </div>
        <div>
          <span className="block text-[11px] font-medium uppercase tracking-wider text-white/40">
            Fee
          </span>
          <span className="font-mono text-xs text-white/80">{feeXlm} XLM</span>
        </div>
        <div>
          <span className="block text-[11px] font-medium uppercase tracking-wider text-white/40">
            Operations
          </span>
          <span className="font-mono text-xs text-white/80">
            {operationCount}
          </span>
        </div>
        <div>
          <span className="block text-[11px] font-medium uppercase tracking-wider text-white/40">
            Network
          </span>
          <span className="font-mono text-xs text-white/80">
            {isSoroban ? "Soroban" : "Classic"}
          </span>
        </div>
      </div>
    </div>
  );
}

async function StreamedOperation({
  operation,
  index,
}: {
  operation: xdr.Operation;
  index: number;
}) {
  const decoded = decodeOperation(operation, index);

  return (
    <XdrStreamErrorBoundary operationIndex={index}>
      <XdrOperationCard operation={decoded} />
    </XdrStreamErrorBoundary>
  );
}

interface XdrStreamServerProps {
  xdr: string;
}

export async function XdrStreamServer({
  xdr: xdrBase64,
}: XdrStreamServerProps) {
  let envelope: xdr.TransactionEnvelope;

  try {
    envelope = xdr.TransactionEnvelope.fromXDR(xdrBase64, "base64");
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to decode XDR envelope";
    throw new Error(`Invalid XDR: ${message}`);
  }

  const envelopeType = envelope.switch();
  let operations: xdr.Operation[];
  let source: string;
  let fee: string;
  let isSoroban = false;

  if (envelopeType === xdr.EnvelopeType.envelopeTypeTxV0()) {
    const v0Tx = envelope.v0().tx();
    operations = v0Tx.operations();
    source = StrKey.encodeEd25519PublicKey(v0Tx.sourceAccountEd25519());
    fee = String(v0Tx.fee());
  } else if (envelopeType === xdr.EnvelopeType.envelopeTypeTxFeeBump()) {
    const feeBumpTx = envelope.feeBump().tx();
    const innerV1 = feeBumpTx.innerTx().v1().tx();
    operations = innerV1.operations();
    source = formatMuxedAccount(feeBumpTx.feeSource());
    fee = feeBumpTx.fee().toString();
    isSoroban = innerV1.ext().switch() === 1;
  } else {
    const v1Tx = envelope.v1().tx();
    operations = v1Tx.operations();
    source = formatMuxedAccount(v1Tx.sourceAccount());
    fee = String(v1Tx.fee());
    isSoroban = v1Tx.ext().switch() === 1;
  }

  return (
    <XdrEnvelopeErrorBoundary xdr={xdrBase64}>
      <div className="space-y-4">
        <Suspense fallback={<HeaderSkeleton />}>
          <TransactionHeader
            envelope={envelope}
            operationCount={operations.length}
            source={source}
            fee={fee}
            isSoroban={isSoroban}
          />
        </Suspense>

        <div className="flex flex-wrap items-center gap-3 text-xs text-white/50">
          <span>
            {operations.length} operation{operations.length !== 1 ? "s" : ""}{" "}
            parsed
          </span>
          <span className="text-white/20">·</span>
          <span>
            Decoded server-side — 0 KB XDR libraries shipped to client
          </span>
        </div>

        {operations.map((op, i) => (
          <Suspense key={i} fallback={<OperationSkeleton />}>
            <StreamedOperation operation={op} index={i} />
          </Suspense>
        ))}
      </div>
    </XdrEnvelopeErrorBoundary>
  );
}
