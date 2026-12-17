import amqplib, { type Channel, type ChannelModel } from 'amqplib';
import { env } from '../config/env.js';

let connection: ChannelModel | null = null;
let publishChannel: Channel | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connectRmq(
  url: string = env.RABBITMQ_URL,
  options?: { maxRetries?: number; initialDelayMs?: number },
): Promise<ChannelModel> {
  if (connection) return connection;

  const maxRetries = options?.maxRetries ?? 10;
  let delayMs = options?.initialDelayMs ?? 1000;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const conn = await amqplib.connect(url);
      conn.on('error', (err) => {
        console.error('[rmq] Connection error:', err);
      });
      conn.on('close', () => {
        connection = null;
        publishChannel = null;
      });
      connection = conn;
      return conn;
    } catch (err) {
      if (attempt === maxRetries) {
        throw err;
      }
      console.warn(
        `[rmq] Connection attempt ${attempt}/${maxRetries} failed; retrying in ${delayMs}ms...`,
      );
      await sleep(delayMs);
      delayMs = Math.min(delayMs * 2, 15000);
    }
  }

  throw new Error('Failed to connect to RabbitMQ');
}

export async function getPublishChannel(): Promise<Channel> {
  if (publishChannel) return publishChannel;
  const conn = await connectRmq();
  const ch = await conn.createChannel();
  ch.on('close', () => {
    publishChannel = null;
  });
  publishChannel = ch;
  return ch;
}

export async function publishJson(
  exchange: string,
  routingKey: string,
  payload: unknown,
): Promise<void> {
  const ch = await getPublishChannel();
  await ch.assertExchange(exchange, 'direct', { durable: true });
  const body = Buffer.from(JSON.stringify(payload), 'utf-8');
  ch.publish(exchange, routingKey, body, {
    persistent: true,
    contentType: 'application/json',
  });
}

export async function closeRmq(): Promise<void> {
  try {
    if (publishChannel) {
      await publishChannel.close();
      publishChannel = null;
    }
  } catch {
    publishChannel = null;
  }
  try {
    if (connection) {
      await connection.close();
      connection = null;
    }
  } catch {
    connection = null;
  }
}
