import { Context } from "hono";
import { MejaModel } from "../../models/meja";

export async function getMeja(c: Context){
    try{
        const meja = await MejaModel.find().lean();
        return c.json({
            data: meja
        }, 200);
    }catch(error){
        return c.json({
            "message": error
        }, 500);
    }
}