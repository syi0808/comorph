export interface TransformFixture {
  readonly name: string;
  readonly path?: string;
  readonly input: string;
  readonly output: string;
  readonly diagnosticCodes?: readonly string[];
}
