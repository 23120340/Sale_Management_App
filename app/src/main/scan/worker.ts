import { parentPort } from 'node:worker_threads'
import { recognizeLabel, closeOcr, type RecognitionMode } from './engine'
import { mergeLabelSides } from '../../shared/scan'
parentPort!.on('message', async (message: { image: Uint8Array; back?: Uint8Array; release?:boolean;mode?:RecognitionMode }) => {
  try {
    if(message.release){await closeOcr();parentPort!.close();return}
    const front=await recognizeLabel(Buffer.from(message.image),message.mode)
    const back=message.back?await recognizeLabel(Buffer.from(message.back)):null
    const fields=back?mergeLabelSides([front.fields,back.fields]):front.fields
    parentPort!.postMessage({ ok: true, result: {...front,fields,backImage:back?.image??null} })
  }
  catch (error) { parentPort!.postMessage({ ok: false, error: error instanceof Error ? error.message : 'Không đọc được ảnh' }) }
})
