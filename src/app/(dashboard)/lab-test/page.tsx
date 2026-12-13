export const dynamic = "force-dynamic"

import { getLabTestDataAction } from "@/app/actions/lab-test"
import { LabTestClient } from "./lab-test-client"

export default async function LabTestPage() {
  const initialData = await getLabTestDataAction()
  return <LabTestClient initialData={initialData} />
}
