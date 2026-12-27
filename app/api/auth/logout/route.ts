import { handleApiError, jsonOk } from "@/src/lib/api-helpers";
import { deleteSession } from "@/src/lib/auth";

export async function POST() {
  try {
    await deleteSession();
    return jsonOk({ loggedOut: true });
  } catch (error) {
    return handleApiError(error);
  }
}
