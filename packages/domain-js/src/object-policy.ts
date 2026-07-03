export interface ObjectPolicyInput {
  followConst?: boolean;
  followSpreads?: boolean;
  followImports?: boolean;
  followFunctionReturns?: boolean;
  requireSingleConsumer?: boolean;
  maxDepth?: number;
  onMissing?: "skip" | "review" | "fail";
  onDynamic?: "skip" | "review" | "fail";
  onAmbiguous?: "skip" | "review" | "fail";
  onSpread?: "skip" | "review" | "fail";
  onMultipleConsumers?: "skip" | "review" | "fail";
  onTargetConflict?: "review" | "fail";
}

export const policy = {
  conservative: {
    followConst: false,
    followSpreads: false,
    followImports: false,
    followFunctionReturns: false,
    requireSingleConsumer: true,
    maxDepth: 1,
  } satisfies ObjectPolicyInput,
  balanced: {
    followConst: true,
    followSpreads: false,
    followImports: false,
    followFunctionReturns: false,
    requireSingleConsumer: true,
    maxDepth: 2,
  } satisfies ObjectPolicyInput,
  aggressive: {
    followConst: true,
    followSpreads: true,
    followImports: false,
    followFunctionReturns: false,
    requireSingleConsumer: true,
    maxDepth: 3,
  } satisfies ObjectPolicyInput,
};
