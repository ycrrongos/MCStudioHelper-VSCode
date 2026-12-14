import * as fs from 'fs';

/**
 * Pure TypeScript Little-Endian Bedrock Edition NBT reader/writer
 * supporting all 12 standard NBT tag types and Bedrock's 8-byte level.dat header.
 */
export enum NbtTagType {
  End = 0,
  Byte = 1,
  Short = 2,
  Int = 3,
  Long = 4,
  Float = 5,
  Double = 6,
  ByteArray = 7,
  String = 8,
  List = 9,
  Compound = 10,
  IntArray = 11,
  LongArray = 12,
}

export type NbtValue =
  | { type: NbtTagType.Byte; value: number }
  | { type: NbtTagType.Short; value: number }
  | { type: NbtTagType.Int; value: number }
  | { type: NbtTagType.Long; value: bigint }
  | { type: NbtTagType.Float; value: number }
  | { type: NbtTagType.Double; value: number }
  | { type: NbtTagType.ByteArray; value: Buffer }
  | { type: NbtTagType.String; value: string }
  | { type: NbtTagType.List; elementType: NbtTagType; value: NbtValue[] }
  | { type: NbtTagType.Compound; value: Map<string, NbtValue> }
  | { type: NbtTagType.IntArray; value: number[] }
  | { type: NbtTagType.LongArray; value: bigint[] };

export interface BedrockLevelDat {
  version: number;
  rootName: string;
  root: Map<string, NbtValue>;
}

class BufferReader {
  private offset = 0;

  constructor(private readonly buf: Buffer) {}

  readUInt8(): number {
    const v = this.buf.readUInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readInt8(): number {
    const v = this.buf.readInt8(this.offset);
    this.offset += 1;
    return v;
  }

  readInt16LE(): number {
    const v = this.buf.readInt16LE(this.offset);
    this.offset += 2;
    return v;
  }

  readUInt16LE(): number {
    const v = this.buf.readUInt16LE(this.offset);
    this.offset += 2;
    return v;
  }

  readInt32LE(): number {
    const v = this.buf.readInt32LE(this.offset);
    this.offset += 4;
    return v;
  }

  readBigInt64LE(): bigint {
    const v = this.buf.readBigInt64LE(this.offset);
    this.offset += 8;
    return v;
  }

  readFloatLE(): number {
    const v = this.buf.readFloatLE(this.offset);
    this.offset += 4;
    return v;
  }

  readDoubleLE(): number {
    const v = this.buf.readDoubleLE(this.offset);
    this.offset += 8;
    return v;
  }

  readString(): string {
    const len = this.readUInt16LE();
    const str = this.buf.toString('utf8', this.offset, this.offset + len);
    this.offset += len;
    return str;
  }

  readBytes(len: number): Buffer {
    const slice = Buffer.from(this.buf.subarray(this.offset, this.offset + len));
    this.offset += len;
    return slice;
  }
}

class BufferWriter {
  private chunks: Buffer[] = [];

  writeUInt8(v: number): void {
    const b = Buffer.allocUnsafe(1);
    b.writeUInt8(v, 0);
    this.chunks.push(b);
  }

  writeInt8(v: number): void {
    const b = Buffer.allocUnsafe(1);
    b.writeInt8(v, 0);
    this.chunks.push(b);
  }

  writeInt16LE(v: number): void {
    const b = Buffer.allocUnsafe(2);
    b.writeInt16LE(v, 0);
    this.chunks.push(b);
  }

  writeUInt16LE(v: number): void {
    const b = Buffer.allocUnsafe(2);
    b.writeUInt16LE(v, 0);
    this.chunks.push(b);
  }

  writeInt32LE(v: number): void {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32LE(v, 0);
    this.chunks.push(b);
  }

  writeBigInt64LE(v: bigint): void {
    const b = Buffer.allocUnsafe(8);
    b.writeBigInt64LE(v, 0);
    this.chunks.push(b);
  }

  writeFloatLE(v: number): void {
    const b = Buffer.allocUnsafe(4);
    b.writeFloatLE(v, 0);
    this.chunks.push(b);
  }

  writeDoubleLE(v: number): void {
    const b = Buffer.allocUnsafe(8);
    b.writeDoubleLE(v, 0);
    this.chunks.push(b);
  }

  writeString(str: string): void {
    const encoded = Buffer.from(str, 'utf8');
    this.writeUInt16LE(encoded.length);
    this.chunks.push(encoded);
  }

  writeBytes(buf: Buffer): void {
    this.chunks.push(buf);
  }

  toBuffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

function readTagPayload(reader: BufferReader, type: NbtTagType): NbtValue {
  switch (type) {
    case NbtTagType.Byte:
      return { type, value: reader.readInt8() };
    case NbtTagType.Short:
      return { type, value: reader.readInt16LE() };
    case NbtTagType.Int:
      return { type, value: reader.readInt32LE() };
    case NbtTagType.Long:
      return { type, value: reader.readBigInt64LE() };
    case NbtTagType.Float:
      return { type, value: reader.readFloatLE() };
    case NbtTagType.Double:
      return { type, value: reader.readDoubleLE() };
    case NbtTagType.ByteArray: {
      const len = reader.readInt32LE();
      return { type, value: reader.readBytes(len) };
    }
    case NbtTagType.String:
      return { type, value: reader.readString() };
    case NbtTagType.List: {
      const elementType = reader.readUInt8() as NbtTagType;
      const len = reader.readInt32LE();
      const items: NbtValue[] = [];
      for (let i = 0; i < len; i++) {
        items.push(readTagPayload(reader, elementType));
      }
      return { type, elementType, value: items };
    }
    case NbtTagType.Compound: {
      const map = new Map<string, NbtValue>();
      while (true) {
        const childType = reader.readUInt8() as NbtTagType;
        if (childType === NbtTagType.End) {
          break;
        }
        const name = reader.readString();
        map.set(name, readTagPayload(reader, childType));
      }
      return { type, value: map };
    }
    case NbtTagType.IntArray: {
      const len = reader.readInt32LE();
      const arr: number[] = [];
      for (let i = 0; i < len; i++) {
        arr.push(reader.readInt32LE());
      }
      return { type, value: arr };
    }
    case NbtTagType.LongArray: {
      const len = reader.readInt32LE();
      const arr: bigint[] = [];
      for (let i = 0; i < len; i++) {
        arr.push(reader.readBigInt64LE());
      }
      return { type, value: arr };
    }
    default:
      throw new Error(`Unsupported NBT tag type: ${type}`);
  }
}

function writeTagPayload(writer: BufferWriter, tag: NbtValue): void {
  switch (tag.type) {
    case NbtTagType.Byte:
      writer.writeInt8(tag.value);
      break;
    case NbtTagType.Short:
      writer.writeInt16LE(tag.value);
      break;
    case NbtTagType.Int:
      writer.writeInt32LE(tag.value);
      break;
    case NbtTagType.Long:
      writer.writeBigInt64LE(tag.value);
      break;
    case NbtTagType.Float:
      writer.writeFloatLE(tag.value);
      break;
    case NbtTagType.Double:
      writer.writeDoubleLE(tag.value);
      break;
    case NbtTagType.ByteArray:
      writer.writeInt32LE(tag.value.length);
      writer.writeBytes(tag.value);
      break;
    case NbtTagType.String:
      writer.writeString(tag.value);
      break;
    case NbtTagType.List:
      writer.writeUInt8(tag.elementType);
      writer.writeInt32LE(tag.value.length);
      for (const item of tag.value) {
        writeTagPayload(writer, item);
      }
      break;
    case NbtTagType.Compound:
      for (const [k, v] of tag.value.entries()) {
        writer.writeUInt8(v.type);
        writer.writeString(k);
        writeTagPayload(writer, v);
      }
      writer.writeUInt8(NbtTagType.End);
      break;
    case NbtTagType.IntArray:
      writer.writeInt32LE(tag.value.length);
      for (const n of tag.value) {
        writer.writeInt32LE(n);
      }
      break;
    case NbtTagType.LongArray:
      writer.writeInt32LE(tag.value.length);
      for (const n of tag.value) {
        writer.writeBigInt64LE(n);
      }
      break;
  }
}

export function nbtByte(value: number | boolean): NbtValue {
  return { type: NbtTagType.Byte, value: typeof value === 'boolean' ? (value ? 1 : 0) : value };
}

export function nbtInt(value: number): NbtValue {
  return { type: NbtTagType.Int, value };
}

export function nbtLong(value: bigint): NbtValue {
  return { type: NbtTagType.Long, value };
}

export function nbtFloat(value: number): NbtValue {
  return { type: NbtTagType.Float, value };
}

export function nbtString(value: string): NbtValue {
  return { type: NbtTagType.String, value };
}

export function nbtCompound(entries: [string, NbtValue][]): NbtValue {
  return { type: NbtTagType.Compound, value: new Map(entries) };
}

/**
 * Create a clean default Bedrock Edition level.dat compound tag.
 */
export function createDefaultLevelDat(levelName: string, seed: bigint): BedrockLevelDat {
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const abilities = nbtCompound([
    ['attackmobs', nbtByte(true)],
    ['attackplayers', nbtByte(true)],
    ['build', nbtByte(true)],
    ['doorsandswitches', nbtByte(true)],
    ['flySpeed', nbtFloat(0.05)],
    ['flying', nbtByte(false)],
    ['instabuild', nbtByte(false)],
    ['invulnerable', nbtByte(false)],
    ['lightning', nbtByte(false)],
    ['mayfly', nbtByte(false)],
    ['mine', nbtByte(true)],
    ['op', nbtByte(true)],
    ['opencontainers', nbtByte(true)],
    ['permissionsLevel', nbtInt(2)],
    ['playerPermissionsLevel', nbtInt(2)],
    ['teleport', nbtByte(true)],
    ['walkSpeed', nbtFloat(0.1)],
  ]);

  const experiments = nbtCompound([
    ['experiments_ever_used', nbtByte(false)],
    ['saved_with_toggled_experiments', nbtByte(false)],
  ]);

  const root = new Map<string, NbtValue>([
    ['BiomeOverride', nbtString('')],
    ['CenterMapsToOrigin', nbtByte(false)],
    ['ConfirmedPlatformLockedContent', nbtByte(false)],
    ['Difficulty', nbtInt(2)],
    ['FlatWorldLayers', nbtString('{"biome_id":1,"block_layers":[{"block_name":"minecraft:bedrock","count":1},{"block_name":"minecraft:dirt","count":2},{"block_name":"minecraft:grass","count":1}],"encoding_version":6,"structure_options":null,"world_version":"version.post_1_18"}\n')],
    ['ForceGameType', nbtByte(false)],
    ['GameType', nbtInt(1)],
    ['Generator', nbtInt(1)],
    ['InventoryVersion', nbtString('1.21.0')],
    ['LANBroadcast', nbtByte(true)],
    ['LANBroadcastIntent', nbtByte(true)],
    ['LastPlayed', nbtLong(nowSec)],
    ['LevelName', nbtString(levelName)],
    ['LimitedWorldOriginX', nbtInt(0)],
    ['LimitedWorldOriginY', nbtInt(32767)],
    ['LimitedWorldOriginZ', nbtInt(0)],
    ['MultiplayerGame', nbtByte(true)],
    ['MultiplayerGameIntent', nbtByte(true)],
    ['NetherScale', nbtInt(8)],
    ['NetworkVersion', nbtInt(685)],
    ['Platform', nbtInt(2)],
    ['PlatformBroadcastIntent', nbtInt(3)],
    ['RandomSeed', nbtLong(seed)],
    ['SpawnV1Villagers', nbtByte(false)],
    ['SpawnX', nbtInt(0)],
    ['SpawnY', nbtInt(32767)],
    ['SpawnZ', nbtInt(0)],
    ['StorageVersion', nbtInt(10)],
    ['Time', nbtLong(0n)],
    ['WorldVersion', nbtInt(1)],
    ['XBLBroadcastIntent', nbtInt(3)],
    ['abilities', abilities],
    ['bonusChestEnabled', nbtByte(false)],
    ['bonusChestSpawned', nbtByte(false)],
    ['cheatsEnabled', nbtByte(true)],
    ['commandblockoutput', nbtByte(true)],
    ['commandblocksenabled', nbtByte(true)],
    ['commandsEnabled', nbtByte(true)],
    ['currentTick', nbtLong(0n)],
    ['dodaylightcycle', nbtByte(true)],
    ['doentitydrops', nbtByte(true)],
    ['dofiretick', nbtByte(true)],
    ['doimmediaterespawn', nbtByte(false)],
    ['doinsomnia', nbtByte(true)],
    ['domobloot', nbtByte(true)],
    ['domobspawning', nbtByte(true)],
    ['dotiledrops', nbtByte(true)],
    ['doweathercycle', nbtByte(true)],
    ['drowningdamage', nbtByte(true)],
    ['eduOffer', nbtInt(0)],
    ['educationFeaturesEnabled', nbtByte(false)],
    ['experiments', experiments],
    ['falldamage', nbtByte(true)],
    ['firedamage', nbtByte(true)],
    ['freezedamage', nbtByte(true)],
    ['functioncommandlimit', nbtInt(10000)],
    ['hasBeenLoadedInCreative', nbtByte(true)],
    ['hasLockedBehaviorPack', nbtByte(false)],
    ['hasLockedResourcePack', nbtByte(false)],
    ['immutableWorld', nbtByte(false)],
    ['isCreatedInEditor', nbtByte(false)],
    ['isExportedFromEditor', nbtByte(false)],
    ['isFromLockedTemplate', nbtByte(false)],
    ['isFromWorldTemplate', nbtByte(false)],
    ['isRandomSeedAllowed', nbtByte(false)],
    ['isSingleUseWorld', nbtByte(false)],
    ['isWorldTemplateOptionLocked', nbtByte(false)],
    ['keepInventory', nbtByte(false)],
    ['lightningLevel', nbtFloat(0)],
    ['lightningTime', nbtInt(0)],
    ['maxcommandchainlength', nbtInt(65535)],
    ['mobgriefing', nbtByte(true)],
    ['naturalregeneration', nbtByte(true)],
    ['pvp', nbtByte(true)],
    ['rainLevel', nbtFloat(0)],
    ['rainTime', nbtInt(0)],
    ['randomtickspeed', nbtInt(1)],
    ['respawnblocksexplode', nbtByte(true)],
    ['sendcommandfeedback', nbtByte(true)],
    ['showcoordinates', nbtByte(true)],
    ['showdeathmessages', nbtByte(true)],
    ['showtags', nbtByte(true)],
    ['spawnMobs', nbtByte(true)],
    ['spawnradius', nbtInt(5)],
    ['startWithMapEnabled', nbtByte(false)],
    ['texturePacksRequired', nbtByte(false)],
    ['tntexplodes', nbtByte(true)],
    ['useMsaGamertagsOnly', nbtByte(false)],
    ['worldStartCount', nbtLong(1n)],
  ]);

  return {
    version: 10,
    rootName: '',
    root,
  };
}

/**
 * Read a Bedrock Edition level.dat file (8-byte LE header + LE NBT payload).
 */
export function readLevelDat(filePath: string): BedrockLevelDat {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 8) {
    throw new Error('level.dat 文件长度不足 8 字节');
  }
  const version = buf.readInt32LE(0);
  const declaredSize = buf.readInt32LE(4);
  const payload = buf.subarray(8, Math.min(buf.length, 8 + declaredSize));

  const reader = new BufferReader(payload);
  const rootType = reader.readUInt8() as NbtTagType;
  if (rootType !== NbtTagType.Compound) {
    throw new Error(`level.dat 根节点不是 Compound 类型 (type=${rootType})`);
  }
  const rootName = reader.readString();
  const rootTag = readTagPayload(reader, NbtTagType.Compound);
  if (rootTag.type !== NbtTagType.Compound || rootTag.value.size === 0) {
    throw new Error('level.dat 内容为空');
  }

  return {
    version,
    rootName,
    root: rootTag.value,
  };
}

/**
 * Write a Bedrock Edition level.dat file (8-byte LE header + LE NBT payload).
 */
export function writeLevelDat(filePath: string, data: BedrockLevelDat): void {
  const writer = new BufferWriter();
  writer.writeUInt8(NbtTagType.Compound);
  writer.writeString(data.rootName);
  writeTagPayload(writer, { type: NbtTagType.Compound, value: data.root });

  const payload = writer.toBuffer();
  const header = Buffer.allocUnsafe(8);
  header.writeInt32LE(data.version, 0);
  header.writeInt32LE(payload.length, 4);

  fs.writeFileSync(filePath, Buffer.concat([header, payload]));
}
