import { searchIndex } from '../guides';

export function GET() {
  return Response.json(searchIndex());
}
